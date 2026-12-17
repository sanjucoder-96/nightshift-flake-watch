const defaultPolicy = { maxAttempts: 3, delayMs: 25 };

export function retryPolicy(overrides = {}) {
  return Object.assign(defaultPolicy, overrides);
}
