// TONE3000 API constants from tone3000.py and tone_session.py.

export const ORIGIN = 'https://www.tone3000.com';
export const API = `${ORIGIN}/api/v1`;
export const CALLBACK_PATH = '/callback';
export const MAX_MODEL_BYTES = 4 * 1024 * 1024;
export const API_HOSTS: ReadonlySet<string> = new Set(['tone3000.com', 'www.tone3000.com']);
export const TONE_GEARS: ReadonlySet<string> = new Set(['amp', 'amp-cab', 'pedal']);
export const USER_AGENT = 'HX Edit NAM (TONE3000 Select)';
export const WINDOWS_DEVICE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9]|CONIN\$|CONOUT\$)$/i;

export const KEY_ENV = 'T3K_PUBLISHABLE_KEY';
export const KEY_PREFIX = 't3k_pub_';
export const KEY_FILE = 'tone3000-publishable-key';

export const CALLBACK_ERROR = 'TONE3000 could not complete sign-in.';
export const INSECURE_REDIRECT = 'TONE3000 returned an insecure redirect.';
export const UNEXPECTED_MODEL_URL = 'TONE3000 returned an unexpected model URL.';
export const DOWNLOAD_LIMIT = 'The TONE3000 response exceeded the download limit.';
