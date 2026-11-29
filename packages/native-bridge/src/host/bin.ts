#!/usr/bin/env node
// Started by the browser through Native Messaging. stdout is the protocol
// channel: never print anything else to it.
import { defaultSocketPath } from './socket.js';
import { runRelay } from './relay.js';

await runRelay({
  input: process.stdin,
  output: process.stdout,
  socketPath: defaultSocketPath(),
  log: (line) => process.stderr.write(`[salutis-connect-host] ${line}\n`),
});
