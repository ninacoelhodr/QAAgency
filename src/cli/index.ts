#!/usr/bin/env node
import { Command } from 'commander';
import { readFileSync } from 'fs';
import { join } from 'path';
import { registerTestCommand } from './commands/test.js';
import { registerConfigCommand } from './commands/config.js';
import { registerInitCommand } from './commands/init.js';

const pkg = JSON.parse(
  readFileSync(join(__dirname, '..', '..', 'package.json'), 'utf-8')
) as { version: string; description: string };

const program = new Command();

program
  .name('qa-agency')
  .description(pkg.description)
  .version(pkg.version);

registerTestCommand(program);
registerConfigCommand(program);
registerInitCommand(program);

program.parse(process.argv);
