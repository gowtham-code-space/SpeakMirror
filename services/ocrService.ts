// OCR.space API Service
const OCR_API_KEY = 'K87510315188957';
const OCR_API_URL = 'https://api.ocr.space/parse/image';

export interface OCRResult {
  text: string;
  success: boolean;
  error?: string;
}

/**
 * Extract text from an image file using OCR.space API
 * @param file - The image file to process
 * @param language - Language code (eng, spa, fre, ger, etc.)
 * @returns Extracted text and status
 */
export async function extractTextFromImage(
  file: File,
  language: string = 'eng'
): Promise<OCRResult> {
  try {
    // Create form data
    const formData = new FormData();
    formData.append('file', file);
    formData.append('apikey', OCR_API_KEY);
    formData.append('language', language);
    formData.append('isOverlayRequired', 'false');
    formData.append('detectOrientation', 'true');
    formData.append('scale', 'true');
    formData.append('OCREngine', '2'); // Use OCR Engine 2 (more accurate)

    // Call OCR.space API
    const response = await fetch(OCR_API_URL, {
      method: 'POST',
      body: formData,
    });

    if (!response.ok) {
      throw new Error(`OCR API request failed: ${response.status}`);
    }

    const data = await response.json();

    // Check for API errors
    if (data.OCRExitCode !== 1 || !data.ParsedResults || data.ParsedResults.length === 0) {
      const errorMessage = data.ErrorMessage?.[0] || 'Failed to process image';
      return {
        text: '',
        success: false,
        error: errorMessage,
      };
    }

    // Extract text from results
    let extractedText = data.ParsedResults[0].ParsedText || '';

    if (!extractedText.trim()) {
      return {
        text: '',
        success: false,
        error: 'No text found in image',
      };
    }

    // Normalize line breaks - preserve paragraph structure
    extractedText = extractedText.replace(/\r\n/g, '\n');
    extractedText = extractedText.replace(/\r/g, '\n');
    
    // Preserve double line breaks (paragraphs), but clean up excessive ones
    extractedText = extractedText.replace(/\n{3,}/g, '\n\n');
    
    // Fix spacing issues without destroying formatting
    // Remove multiple spaces but keep single spaces
    extractedText = extractedText.replace(/[ \t]{2,}/g, ' ');
    
    // Fix spacing around punctuation (common OCR issue)
    // Remove space before punctuation
    extractedText = extractedText.replace(/\s+([.,!?;:\)])/g, '$1');
    // Add space after punctuation if missing (unless at line end)
    extractedText = extractedText.replace(/([.,!?;:])([A-Za-z0-9])/g, '$1 $2');
    // Fix opening punctuation
    extractedText = extractedText.replace(/(\()\s+/g, '$1');
    
    // Clean up line breaks with proper spacing
    // Remove trailing spaces at end of lines
    extractedText = extractedText.replace(/[ \t]+\n/g, '\n');
    // Remove leading spaces at start of lines (except intentional indentation)
    extractedText = extractedText.replace(/\n[ \t]+/g, '\n');
    
    // Final trim
    extractedText = extractedText.trim();

    return {
      text: extractedText,
      success: true,
    };
  } catch (error) {
    console.error('OCR extraction failed:', error);
    return {
      text: '',
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error occurred',
    };
  }
}

/**
 * Map language names to OCR.space language codes
 */
export function getOCRLanguageCode(language: string): string {
  const languageMap: Record<string, string> = {
    'English': 'eng',
    'Spanish': 'spa',
    'French': 'fre',
    'German': 'ger',
    'Chinese': 'chs',
    'Mandarin': 'chs',
    'Tamil': 'tam',
    'Arabic': 'ara',
    'Japanese': 'jpn',
    'Korean': 'kor',
    'Portuguese': 'por',
    'Italian': 'ita',
    'Dutch': 'dut',
    'Russian': 'rus',
  };

  return languageMap[language] || 'eng';
}
