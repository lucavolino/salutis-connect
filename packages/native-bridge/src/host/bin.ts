#!/usr/bin/env node
// Started by the browser through Native Messaging. stdout is the protocol
// channel: never print anything else to it.
import { loadHostConfig } from './config.js';
import { launchReceiver } from './launcher.js';
import { defaultHostConfigPath, defaultQueueDir, defaultSocketPath } from './socket.js';
import { runRelay } from './relay.js';

const log = (line: string) => process.stderr.write(`[salutis-connect-host] ${line}\n`);
const socketPath = defaultSocketPath();
const config = loadHostConfig(defaultHostConfigPath(), log);

await runRelay({
  input: process.stdin,
  output: process.stdout,
  socketPath,
  launch: () => launchReceiver(config, socketPath),
  queueDir: defaultQueueDir(),
  queueLimits: config.queue,
  log,
});
