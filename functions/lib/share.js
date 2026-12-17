// Short share links (/api/s, /s/:code): what may be stored, and how a stored value is
// written into the hand-off page.

// A share code is encodeCompany()'s output: unpadded base64, with a "v2c_<game>_" prefix
// for campaign companies. Warrior notes have no length limit, so the cap is generous.
export const ENCODED_MAX = 64 * 1024
const SHARE_CODE = /^(v2c_\d+_)?[A-Za-z0-9+/]+$/

export function isShareCode(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= ENCODED_MAX && SHARE_CODE.test(value)
}

// JSON that is safe inside an inline <script>. JSON.stringify alone leaves "</script>",
// "<!--" and U+2028/U+2029 as they are, which lets a stored string end the script block.
export function scriptJson(value) {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
}
