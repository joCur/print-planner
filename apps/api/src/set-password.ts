import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { createDatabase } from "@print-planner/db";
import { createAuth } from "./auth.ts";
import { loadConfig } from "./config.ts";

// Sets a user's password and signs them out everywhere, for operators without mail.
// The password is read from standard input so it never shows up in the process list or the
// shell history: typed at a hidden prompt in a terminal, or as the first line of piped input.

const usage = "Usage: node apps/api/src/set-password.ts <email>";

// Problems the operator can fix are reported in one line; anything else surfaces with its stack.
class OperatorError extends Error {}

async function readHidden(prompt: string): Promise<string> {
  process.stderr.write(prompt);
  // Readline echoes what is typed to its output; a discarding output keeps the password off screen.
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const input = createInterface({ input: process.stdin, output: silent, terminal: true });
  const answer = await input.question("");
  input.close();
  process.stderr.write("\n");
  return answer;
}

async function readFirstLine(): Promise<string> {
  const input = createInterface({ input: process.stdin });
  for await (const line of input) {
    input.close();
    return line;
  }
  throw new OperatorError("No password on standard input");
}

async function readNewPassword(): Promise<string> {
  if (!process.stdin.isTTY) {
    return readFirstLine();
  }
  const password = await readHidden("New password: ");
  if ((await readHidden("Repeat the new password: ")) !== password) {
    throw new OperatorError("The passwords do not match");
  }
  return password;
}

const [email, ...extra] = process.argv.slice(2);
if (email === undefined || extra.length > 0) {
  console.error(usage);
  process.exit(2);
}

const config = loadConfig(process.env);
const { db, close } = createDatabase(config.DATABASE_URL);

try {
  const auth = createAuth(db, { registrationEnabled: config.REGISTRATION_ENABLED, mailer: null });
  const context = await auth.$context;
  const found = await context.internalAdapter.findUserByEmail(email);
  if (found === null) {
    throw new OperatorError(`No account with the email ${email}`);
  }
  if ((await context.internalAdapter.findCredentialAccount(found.user.id)) === null) {
    throw new OperatorError(`The account ${found.user.email} has no password to set`);
  }

  const password = await readNewPassword();
  const { minPasswordLength, maxPasswordLength } = context.password.config;
  if (password.length < minPasswordLength || password.length > maxPasswordLength) {
    throw new OperatorError(
      `The password must be between ${minPasswordLength} and ${maxPasswordLength} characters`,
    );
  }

  await context.internalAdapter.updatePassword(
    found.user.id,
    await context.password.hash(password),
  );
  await context.internalAdapter.deleteUserSessions(found.user.id);
  console.log(`Password set for ${found.user.email}. All of its sessions are signed out.`);
} catch (error) {
  if (!(error instanceof OperatorError)) {
    throw error;
  }
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await close();
}
