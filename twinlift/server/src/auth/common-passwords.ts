/**
 * A short list of the most common passwords that pass a 12-character minimum.
 * In production, also check against Have I Been Pwned's k-anonymity range API
 * (only the first 5 hex chars of the SHA-1 leave your server).
 */
export const COMMON_PASSWORDS = new Set([
  "123456789012", "1234567890123", "password1234", "password12345", "passwordpassword", "qwertyuiopas",
  "qwerty123456", "iloveyou1234", "111111111111", "000000000000", "123123123123", "abcdefghijkl",
  "abc123abc123", "letmein12345", "welcome12345", "admin1234567", "football1234", "baseball1234",
  "trustno11234", "superman1234", "1q2w3e4r5t6y", "qazwsxedcrfv", "zaq12wsxcde3", "password123!",
  "Password123!".toLowerCase(), "changeme1234", "powerlifting", "deadlift1234", "benchpress12", "squat1234567",
  "twinlift1234", "gymrat123456", "liftheavy123", "strongman123",
]);
