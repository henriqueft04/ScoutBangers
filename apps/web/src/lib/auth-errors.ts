import { friendlyError } from "./api-error.ts"

/** Why Supabase Auth refused, in words, by its `code`. */
const AUTH_ERRORS: Record<string, string> = {
  invalid_credentials: "Email ou palavra-passe errados.",
  email_not_confirmed: "Confirma primeiro a conta no email que te enviámos.",
  user_already_exists: "Já existe uma conta com este email. Inicia sessão.",
  email_exists: "Já existe uma conta com este email. Inicia sessão.",
  weak_password: "Escolhe uma palavra-passe mais forte.",
  email_address_invalid: "Este email não é válido.",
  signup_disabled: "Não é possível criar contas novas de momento.",
  user_banned: "Esta conta está suspensa.",
  over_request_rate_limit: "Demasiadas tentativas. Espera um pouco e tenta outra vez.",
  over_email_send_rate_limit:
    "Demasiados emails enviados. Espera um pouco e tenta outra vez.",
}

export function authErrorMessage(
  error: { code?: string },
  fallback: string
): string {
  const message = friendlyError(error, fallback)
  return error.code && Object.hasOwn(AUTH_ERRORS, error.code)
    ? AUTH_ERRORS[error.code]!
    : message
}
