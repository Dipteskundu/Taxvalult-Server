import { logger } from '../../config/logger.js';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface EmailAdapter {
  readonly name: string;
  send(message: EmailMessage): Promise<void>;
}

/**
 * Development adapter: logs the message instead of sending it, so the whole
 * auth flow (verification, reset, invitations) is testable offline.
 * Swap in an SMTP/API adapter by changing configuration later (SRS 3.1).
 */
class ConsoleEmailAdapter implements EmailAdapter {
  readonly name = 'console';

  async send(message: EmailMessage): Promise<void> {
    logger.info(
      { to: message.to, subject: message.subject },
      `email [console] ${message.text.split('\n')[0] ?? ''}`,
    );
    // Surface actionable links in the dev console so testers can click through.
    const urls = message.text.match(/https?:\/\/\S+/g) ?? [];
    if (urls.length > 0) {
      for (const url of urls) {
        logger.info({ url, subject: message.subject }, 'email link');
      }
    }
  }
}

export const emailAdapter: EmailAdapter = new ConsoleEmailAdapter();
