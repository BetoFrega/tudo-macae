/**
 * The Worker stopped waiting for a message, but `EMAIL.send` cannot be cancelled: the mail service may
 * still deliver it, so the caller must treat it as possibly sent, not as refused.
 */
export class MailDeliveryDeadline extends Error {
  constructor() {
    super("Email delivery deadline");
    this.name = "MailDeliveryDeadline";
  }
}
