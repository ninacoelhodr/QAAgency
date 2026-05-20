import { Command } from 'commander';
import chalk from 'chalk';
import ora from 'ora';
import inquirer from 'inquirer';
import { loadConfig, setConfigKey, saveApiKeyForProvider } from '../../config/manager.js';
import { createLLMProvider } from '../../llm/provider.js';
import { MemoryManager } from '../../memory/manager.js';
import { Orchestrator } from '../../agents/orchestrator.js';
import { selectFeatures, promptApiKey } from '../prompts.js';
import { MODELS, PROVIDER_LABELS, modelsForProvider, getDefaultModel } from '../../llm/models.js';
import type { LLMProvider } from '../../types/config.js';

interface TestOptions {
  includeA11y: boolean;
  includePerf: boolean;
  dryRun: boolean;
  headed: boolean;
  model?: string;
  provider?: string;
  username?: string;
  password?: string;
}

export function registerTestCommand(program: Command): void {
  program
    .command('test <url> [username] [password]')
    .description('Analyze a website and generate tests')
    .addHelpText('after', `
Examples:
  qa-agency test https://example.com
  qa-agency test https://example.com admin secret123
  qa-agency test https://example.com --username admin --password secret123
  qa-agency test https://example.com --model gpt-5.5 --dry-run`)
    .option('--include-a11y', 'Include accessibility tests', false)
    .option('--include-perf', 'Include performance tests', false)
    .option('--dry-run', 'Show test plan without generating files', false)
    .option('--headed', 'Run browser in headed (visible) mode', false)
    .option('--model <model>', 'Override the LLM model for this run')
    .option('--provider <provider>', 'Override the LLM provider for this run')
    .option('--username <username>', 'Login username (alternative to positional arg)')
    .option('--password <password>', 'Login password (alternative to positional arg)')
    .action(async (url: string, positionalUser: string | undefined, positionalPass: string | undefined, opts: TestOptions) => {
      // Merge positional args with named flags — flags take precedence
      const username = opts.username ?? positionalUser;
      const password = opts.password ?? positionalPass;
      console.log(chalk.bold('\nQAAgency - Multi-Agent QA System\n'));

      // Validate URL
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(url);
      } catch {
        console.error(chalk.red(`Invalid URL: ${url}`));
        process.exit(1);
      }

      // Load config
      const config = loadConfig();

      // Apply per-run model/provider overrides
      if (opts.provider) {
        config.llm.provider = opts.provider as typeof config.llm.provider;
      }
      if (opts.model) {
        // Auto-detect provider from model catalog if not explicitly set
        if (!opts.provider) {
          const entry = MODELS.find(m => m.value === opts.model);
          if (entry) config.llm.provider = entry.provider;
        }
        config.llm.model = opts.model;
      }

      // If no API key, run first-time setup inline
      if (!config.llm.apiKey) {
        console.log(chalk.yellow('No API key found. Let\'s set one up quickly.\n'));

        const { provider } = await inquirer.prompt<{ provider: LLMProvider }>([
          {
            type: 'list',
            name: 'provider',
            message: 'Select your LLM provider:',
            choices: Object.entries(PROVIDER_LABELS).map(([value, name]) => ({ name, value })),
          },
        ]);

        const providerModels = modelsForProvider(provider);
        const { model } = await inquirer.prompt<{ model: string }>([
          {
            type: 'list',
            name: 'model',
            message: `Select model (${PROVIDER_LABELS[provider]}):`,
            choices: providerModels.map(m => ({
              name: `${m.name}  ${chalk.dim('— ' + m.description)}`,
              value: m.value,
            })),
          },
        ]);

        const apiKey = await promptApiKey(PROVIDER_LABELS[provider]);

        setConfigKey('llm.provider', provider);
        setConfigKey('llm.model', model);
        saveApiKeyForProvider(provider, apiKey);

        config.llm.provider = provider;
        config.llm.model = model;
        config.llm.apiKey = apiKey;

        console.log(chalk.green('\n✓ Configuration saved. Continuing...\n'));
      }

      // Feature selection (if not specified via flags, ask interactively)
      let features = { accessibility: opts.includeA11y, performance: opts.includePerf };
      if (!opts.includeA11y && !opts.includePerf && !opts.dryRun) {
        features = await selectFeatures();
      }

      config.features = { ...config.features, ...features };
      config.browser.headless = !opts.headed;

      console.log(chalk.dim(`Using: ${config.llm.provider} / ${config.llm.model}\n`));

      const spinner = ora('Initializing agents...').start();

      try {
        const llm = createLLMProvider(config.llm);
        const memory = new MemoryManager(parsedUrl.href, llm);
        const orchestrator = new Orchestrator({ config, llm, memory });

        spinner.text = 'Opening browser and exploring site...';

        await orchestrator.run({
          url: parsedUrl.href,
          credentials: username ? { username, password: password } : undefined,
          dryRun: opts.dryRun,
          onProgress: (msg: string) => {
            spinner.text = msg;
          },
          onPause: () => { spinner.clear(); spinner.stop(); },
          onResume: (msg: string) => { spinner.text = msg; spinner.start(); },
        });

        spinner.succeed(chalk.green('Done!'));
      } catch (err) {
        spinner.fail(chalk.red('Failed'));
        const message = err instanceof Error ? err.message : String(err);
        console.error(chalk.red('\nError: ' + message));
        if (process.env.DEBUG) {
          console.error(err);
        }
        process.exit(1);
      }
    });
}
