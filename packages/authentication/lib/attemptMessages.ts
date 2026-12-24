// Shared with the browser on every page: importing a validator here ships it to all of them.
export const humanChallengeMessage = "Confirme que você não é um robô e tente novamente.";

export function authenticationRetryMessage(retryAfter: number) {
  return `Muitas tentativas. Aguarde ${Math.max(1, Math.ceil(retryAfter))} segundos e tente novamente.`;
}
