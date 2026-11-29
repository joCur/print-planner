import { createServer as createHttpServer } from "node:http";
import { createServer as createSmtpServer } from "node:net";

// Plays the SMTP server for the app, so end-to-end tests never send real mail. It speaks just
// enough SMTP for one message per connection, without TLS or authentication, and lists what it
// received over HTTP.
const smtpPort = Number(process.argv[2]);
const httpPort = Number(process.argv[3]);

interface ReceivedMail {
  to: string;
  subject: string;
  text: string;
}

const received: ReceivedMail[] = [];

// Decodes RFC 2047 encoded words in both the B (base64) and Q (quoted-printable) forms.
function decodeWords(value: string): string {
  return value
    .replace(/\?=\s+=\?/g, "?==?")
    .replace(/=\?UTF-8\?([BQ])\?([^?]*)\?=/gi, (_word, form: string, encoded: string) =>
      form.toUpperCase() === "B"
        ? Buffer.from(encoded, "base64").toString("utf8")
        : decodeQuotedPrintable(encoded.replaceAll("_", " ")),
    );
}

function decodeQuotedPrintable(value: string): string {
  const bytes = value
    .replace(/=\r\n/g, "")
    .replace(/=([0-9A-F]{2})/gi, (_match, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    );
  return Buffer.from(bytes, "latin1").toString("utf8");
}

function decodeBody(body: string, encoding: string): string {
  switch (encoding.toLowerCase()) {
    case "base64":
      return Buffer.from(body.replaceAll("\r\n", ""), "base64").toString("utf8");
    case "quoted-printable":
      return decodeQuotedPrintable(body);
    default:
      return body;
  }
}

function parse(data: string): ReceivedMail {
  const separator = data.indexOf("\r\n\r\n");
  const head = data.slice(0, separator);
  const body = data.slice(separator + 4).replace(/^\.\./gm, ".");
  // Long header values continue on lines that start with whitespace.
  const headers = new Map(
    head
      .replace(/\r\n[ \t]+/g, " ")
      .split("\r\n")
      .map((line) => {
        const colon = line.indexOf(":");
        return [line.slice(0, colon).toLowerCase(), line.slice(colon + 1).trim()] as const;
      }),
  );
  return {
    to: headers.get("to") ?? "",
    subject: decodeWords(headers.get("subject") ?? ""),
    text: decodeBody(body, headers.get("content-transfer-encoding") ?? "7bit"),
  };
}

createSmtpServer((socket) => {
  let buffer = "";
  let inData = false;
  socket.setEncoding("utf8");
  socket.write("220 mail stand-in\r\n");
  socket.on("data", (chunk: string) => {
    buffer += chunk;
    while (true) {
      if (inData) {
        const end = buffer.indexOf("\r\n.\r\n");
        if (end === -1) {
          return;
        }
        received.push(parse(buffer.slice(0, end)));
        buffer = buffer.slice(end + 5);
        inData = false;
        socket.write("250 queued\r\n");
        continue;
      }
      const end = buffer.indexOf("\r\n");
      if (end === -1) {
        return;
      }
      const command = buffer.slice(0, end).toUpperCase();
      buffer = buffer.slice(end + 2);
      if (command.startsWith("EHLO")) {
        socket.write("250 mail stand-in\r\n");
      } else if (command === "DATA") {
        inData = true;
        socket.write("354 go ahead\r\n");
      } else if (command === "QUIT") {
        socket.end("221 bye\r\n");
      } else {
        socket.write("250 ok\r\n");
      }
    }
  });
}).listen(smtpPort);

createHttpServer((request, response) => {
  const url = new URL(request.url ?? "/", `http://localhost:${httpPort}`);
  if (url.pathname === "/health") {
    response.writeHead(204).end();
    return;
  }
  if (url.pathname === "/messages") {
    const to = url.searchParams.get("to");
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(received.filter((mail) => mail.to === to)));
    return;
  }
  response.writeHead(404).end();
}).listen(httpPort);
