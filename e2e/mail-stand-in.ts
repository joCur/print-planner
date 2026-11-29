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

function decodeWord(value: string): string {
  return value.replace(/=\?UTF-8\?B\?([^?]+)\?=/gi, (_word, base64: string) =>
    Buffer.from(base64, "base64").toString("utf8"),
  );
}

function parse(data: string): ReceivedMail {
  const [head = "", body = ""] = data.split("\r\n\r\n");
  const headers = new Map(
    head.split("\r\n").map((line) => {
      const colon = line.indexOf(":");
      return [line.slice(0, colon).toLowerCase(), line.slice(colon + 1).trim()] as const;
    }),
  );
  return {
    to: headers.get("to") ?? "",
    subject: decodeWord(headers.get("subject") ?? ""),
    text: Buffer.from(body.replaceAll("\r\n", ""), "base64").toString("utf8"),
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
