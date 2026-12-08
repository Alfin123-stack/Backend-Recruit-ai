const { AppError } = require("../../utils/errors");

// Error internal dari satu panggilan ke satu provider/model.
class LLMError extends Error {
  constructor(message, { status, code, retryable = false } = {}) {
    super(message);
    this.name = "LLMError";
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

// Dilempar kalau SEMUA provider/model di rantai gagal. Turunan AppError -> errorHandler
// membalas 503 dengan pesan aman (detail percobaan hanya masuk log).
class LLMUnavailableError extends AppError {
  constructor(message = "Layanan AI sedang tidak tersedia, coba lagi sebentar lagi.", attempts = []) {
    super(message, 503);
    this.attempts = attempts;
  }
}

module.exports = { LLMError, LLMUnavailableError };
