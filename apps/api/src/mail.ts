import { createTransport } from "nodemailer";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

const timeoutMs = 10_000;

// Implicit TLS for smtps://; smtp:// upgrades with STARTTLS whenever the server offers it. With
// credentials, STARTTLS is required, so the password never travels in plain text.
export function createSmtpMailer({ url, from }: { url: URL; from: string }): Mailer {
  const secure = url.protocol === "smtps:";
  const username = decodeURIComponent(url.username);
  const transport = createTransport({
    host: url.hostname,
    port: Number(url.port || (secure ? 465 : 587)),
    secure,
    requireTLS: !secure && username !== "",
    auth: username ? { user: username, pass: decodeURIComponent(url.password) } : undefined,
    connectionTimeout: timeoutMs,
    greetingTimeout: timeoutMs,
    socketTimeout: timeoutMs,
  });

  return {
    async send(message) {
      await transport.sendMail({ from, ...message });
    },
  };
}
