import { randomUUID } from "node:crypto";
import { connect as connectTcp, type Socket } from "node:net";
import { connect as connectTls, type TLSSocket } from "node:tls";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

const timeoutMs = 10_000;

interface Reply {
  code: number;
  lines: string[];
}

// Reads SMTP replies line by line; a reply ends at the line whose code is followed by a space.
class SmtpConnection {
  private buffer = "";
  private pending: Reply["lines"] = [];
  private replies: Reply[] = [];
  private waiting: { resolve: (reply: Reply) => void; reject: (error: Error) => void } | null =
    null;
  private failure: Error | null = null;
  socket: Socket | TLSSocket;

  constructor(socket: Socket | TLSSocket) {
    this.socket = socket;
    this.listen(socket);
  }

  private listen(socket: Socket | TLSSocket) {
    socket.setEncoding("utf8");
    socket.setTimeout(timeoutMs, () => {
      socket.destroy(new Error(`The mail server did not answer within ${timeoutMs} ms`));
    });
    socket.on("data", (chunk: string) => this.receive(chunk));
    socket.on("error", (error) => this.fail(error));
    socket.on("close", () => this.fail(new Error("The mail server closed the connection")));
  }

  private receive(chunk: string) {
    this.buffer += chunk;
    let end = this.buffer.indexOf("\r\n");
    while (end !== -1) {
      const line = this.buffer.slice(0, end);
      this.buffer = this.buffer.slice(end + 2);
      this.pending.push(line.slice(4));
      if (line[3] !== "-") {
        this.replies.push({ code: Number(line.slice(0, 3)), lines: this.pending });
        this.pending = [];
      }
      end = this.buffer.indexOf("\r\n");
    }
    this.deliver();
  }

  private fail(error: Error) {
    this.failure ??= error;
    this.deliver();
  }

  private deliver() {
    if (!this.waiting) {
      return;
    }
    const reply = this.replies.shift();
    if (reply) {
      this.waiting.resolve(reply);
      this.waiting = null;
    } else if (this.failure) {
      this.waiting.reject(this.failure);
      this.waiting = null;
    }
  }

  read(): Promise<Reply> {
    return new Promise((resolve, reject) => {
      this.waiting = { resolve, reject };
      this.deliver();
    });
  }

  async expect(code: number, command: string): Promise<Reply> {
    const reply = await this.read();
    if (reply.code !== code) {
      throw new Error(
        `The mail server answered ${command} with ${reply.code} ${reply.lines.join(" ")}`,
      );
    }
    return reply;
  }

  async command(line: string, code: number, label = line): Promise<Reply> {
    this.socket.write(`${line}\r\n`);
    return this.expect(code, label);
  }

  async upgrade(servername: string): Promise<void> {
    const plain = this.socket;
    plain.removeAllListeners("data");
    plain.removeAllListeners("error");
    plain.removeAllListeners("close");
    plain.setTimeout(0);
    const secure = connectTls({ socket: plain, servername });
    await new Promise<void>((resolve, reject) => {
      secure.once("secureConnect", resolve);
      secure.once("error", reject);
    });
    this.socket = secure;
    this.listen(secure);
  }
}

function open(url: URL): Promise<SmtpConnection> {
  const implicitTls = url.protocol === "smtps:";
  const port = Number(url.port || (implicitTls ? 465 : 587));
  return new Promise((resolve, reject) => {
    const socket = implicitTls
      ? connectTls({ host: url.hostname, port, servername: url.hostname })
      : connectTcp({ host: url.hostname, port });
    socket.once(implicitTls ? "secureConnect" : "connect", () => {
      socket.removeListener("error", reject);
      resolve(new SmtpConnection(socket));
    });
    socket.once("error", reject);
  });
}

function addressOf(mailbox: string): string {
  return /<([^>]+)>/.exec(mailbox)?.[1] ?? mailbox.trim();
}

function encodedWord(text: string): string {
  return `=?UTF-8?B?${Buffer.from(text, "utf8").toString("base64")}?=`;
}

// Base64 never starts a line with a dot, so the body needs no dot-stuffing.
function compose(from: string, message: MailMessage, host: string): string {
  const body = Buffer.from(message.text.replace(/\r?\n/g, "\r\n"), "utf8")
    .toString("base64")
    .replace(/.{76}/g, "$&\r\n");
  return [
    `From: ${from}`,
    `To: ${message.to}`,
    `Subject: ${encodedWord(message.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${randomUUID()}@${host}>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    body,
  ].join("\r\n");
}

// A small SMTP client: implicit TLS for smtps://, STARTTLS whenever the server offers it for
// smtp://. Credentials are only ever sent over TLS.
export function createSmtpMailer({ url, from }: { url: URL; from: string }): Mailer {
  const username = decodeURIComponent(url.username);
  const password = decodeURIComponent(url.password);
  const senderHost = addressOf(from).split("@")[1] ?? url.hostname;

  return {
    async send(message) {
      const connection = await open(url);
      try {
        await connection.expect(220, "the greeting");
        const hello = await connection.command(`EHLO ${senderHost}`, 250, "EHLO");
        const offersStartTls = hello.lines.some((line) => /^STARTTLS\b/i.test(line));
        if (url.protocol === "smtp:" && offersStartTls) {
          await connection.command("STARTTLS", 220);
          await connection.upgrade(url.hostname);
          await connection.command(`EHLO ${senderHost}`, 250, "EHLO");
        }
        if (username) {
          if (!("encrypted" in connection.socket)) {
            throw new Error("The mail server offers no TLS; refusing to send the SMTP password");
          }
          const credentials = Buffer.from(`\0${username}\0${password}`, "utf8").toString("base64");
          await connection.command(`AUTH PLAIN ${credentials}`, 235, "AUTH PLAIN");
        }
        await connection.command(`MAIL FROM:<${addressOf(from)}>`, 250, "MAIL FROM");
        await connection.command(`RCPT TO:<${addressOf(message.to)}>`, 250, "RCPT TO");
        await connection.command("DATA", 354);
        await connection.command(`${compose(from, message, senderHost)}\r\n.`, 250, "the message");
        await connection.command("QUIT", 221);
      } finally {
        connection.socket.destroy();
      }
    },
  };
}
