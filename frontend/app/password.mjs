// Keep this in sync with Signup.check_password in backend/main.py.
export function passwordChecks(value) {
  const checks = [
    ['At least 8 characters', Array.from(value).length >= 8],
    ['At least one uppercase letter', /\p{Lu}/u.test(value)],
    ['At least one lowercase letter', /\p{Ll}/u.test(value)],
    ['At least one number', /\p{Nd}/u.test(value)],
    ['At least one special character', /[\p{P}\p{S}]/u.test(value)],
  ]
  const count = checks.filter(([, met]) => met).length
  const valid = count === checks.length
  return {
    checks,
    valid,
    strength: valid ? 'Strong' : count >= 3 ? 'Medium' : 'Weak',
  }
}
