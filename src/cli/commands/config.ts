import { Command } from 'commander';
import chalk from 'chalk';
import inquirer from 'inquirer';
import { setConfigKey, loadConfig, getStoredApiKey, saveApiKeyForProvider } from '../../config/manager.js';
import { promptApiKey } from '../prompts.js';
import { MODELS, PROVIDER_LABELS, modelsForProvider, getDefaultModel } from '../../llm/models.js';
import type { LLMProvider } from '../../types/config.js';

export function registerConfigCommand(program: Command): void {
  const config = program
    .command('config')
    .description('Manage QAAgency configuration');

  config
    .command('set <key> [value]')
    .description('Set a configuration value  e.g. llm.model gpt-4.1')
    .action(async (key: string, value?: string) => {
      const resolvedValue = value ?? (await promptApiKey(key));
      setConfigKey(key, resolvedValue);
      console.log(chalk.green(`✓ Set ${key} = ${key.toLowerCase().includes('key') ? '***' : resolvedValue}`));
    });

  config
    .command('show')
    .description('Show current configuration')
    .action(() => {
      const cfg = loadConfig();
      const safe = JSON.parse(JSON.stringify(cfg)) as typeof cfg;
      if (safe.llm.apiKey) safe.llm.apiKey = '***';
      console.log(JSON.stringify(safe, null, 2));
    });

  config
    .command('model')
    .description('Select provider + model (asks for API key if not yet configured for that provider)')
    .action(async () => {
      const cfg = loadConfig();

      // Show current config as context
      if (cfg.llm.model) {
        console.log(chalk.dim(`Current: ${PROVIDER_LABELS[cfg.llm.provider] ?? cfg.llm.provider} / ${cfg.llm.model}\n`));
      }

      const { provider } = await inquirer.prompt<{ provider: LLMProvider }>([
        {
          type: 'list',
          name: 'provider',
          message: 'Select provider:',
          choices: Object.entries(PROVIDER_LABELS).map(([value, name]) => {
            const hasKey = !!getStoredApiKey(value as LLMProvider);
            const tag = hasKey ? chalk.green(' ✓ key saved') : chalk.yellow(' ⚠ no key');
            return { name: `${name}${tag}`, value };
          }),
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

      setConfigKey('llm.provider', provider);
      setConfigKey('llm.model', model);

      // Check if we already have an API key for this provider
      const existingKey = getStoredApiKey(provider);
      if (!existingKey) {
        console.log(chalk.yellow(`\nNo API key found for ${PROVIDER_LABELS[provider]}.`));
        const apiKey = await promptApiKey(PROVIDER_LABELS[provider]);
        saveApiKeyForProvider(provider, apiKey);
        console.log(chalk.green(`✓ API key saved`));
      } else {
        console.log(chalk.dim('\nAPI key already saved for this provider.'));
      }

      console.log(chalk.green(`\n✓ Provider : ${PROVIDER_LABELS[provider]}`));
      console.log(chalk.green(`✓ Model    : ${model}`));
    });

  config
    .command('api-key')
    .description('Set API key (and optionally pick provider + model)')
    .option('--openai <key>',    'Set OpenAI API key')
    .option('--anthropic <key>', 'Set Anthropic API key')
    .option('--deepseek <key>',  'Set DeepSeek API key')
    .option('--model <model>',   'Override the model (optional)')
    .action(async (opts: {
      openai?: string;
      anthropic?: string;
      deepseek?: string;
      model?: string;
    }) => {
      let provider: LLMProvider | undefined;
      let apiKey: string | undefined;

      if (opts.openai)    { provider = 'openai';    apiKey = opts.openai; }
      if (opts.anthropic) { provider = 'anthropic'; apiKey = opts.anthropic; }
      if (opts.deepseek)  { provider = 'deepseek';  apiKey = opts.deepseek; }

      if (!provider || !apiKey) {
        // Interactive fallback
        const answers = await inquirer.prompt<{ provider: LLMProvider }>([
          {
            type: 'list',
            name: 'provider',
            message: 'Select provider:',
            choices: Object.entries(PROVIDER_LABELS).map(([value, name]) => ({ name, value })),
          },
        ]);
        provider = answers.provider;
        apiKey = await promptApiKey(PROVIDER_LABELS[provider]);
      }

      const model = opts.model ?? getDefaultModel(provider);
      setConfigKey('llm.provider', provider);
      setConfigKey('llm.model', model);
      saveApiKeyForProvider(provider, apiKey);

      console.log(chalk.green(`✓ ${PROVIDER_LABELS[provider]} API key saved`));
      console.log(`  Model: ${model}`);
      console.log(chalk.dim('Run "qa-agency config model" to change the model anytime.'));
    });

  config
    .command('models [model]')
    .description('Select model interactively, or set directly: qa-agency config models gpt-5.4-mini')
    .action(async (model?: string) => {
      const cfg = loadConfig();

      // Direct set: qa-agency config models gpt-5.4-mini
      if (model) {
        const entry = MODELS.find(m => m.value === model);
        if (!entry) {
          console.error(chalk.red(`Unknown model: "${model}"`));
          console.error(chalk.dim('Run "qa-agency config models" to pick interactively.'));
          process.exit(1);
        }
        await applyModelSelection(entry.provider, entry.value);
        return;
      }

      // Interactive: show grouped list with arrow keys
      if (cfg.llm.model) {
        console.log(chalk.dim(`Current: ${PROVIDER_LABELS[cfg.llm.provider] ?? cfg.llm.provider} / ${cfg.llm.model}\n`));
      }

      const allChoices = (['openai', 'anthropic', 'google', 'deepseek'] as LLMProvider[]).flatMap(p => [
        new inquirer.Separator(chalk.bold(`\n  ── ${PROVIDER_LABELS[p]} ──`)),
        ...modelsForProvider(p).map(m => ({
          name: `  ${m.name.padEnd(22)} ${chalk.dim(m.description)}`,
          value: m.value,
          short: m.name,
        })),
      ]);

      const { selectedModel } = await inquirer.prompt<{ selectedModel: string }>([
        {
          type: 'list',
          name: 'selectedModel',
          message: 'Select a model:',
          choices: allChoices,
          pageSize: 18,
        },
      ]);

      const entry = MODELS.find(m => m.value === selectedModel)!;
      await applyModelSelection(entry.provider, entry.value);
    });

  async function applyModelSelection(provider: LLMProvider, model: string): Promise<void> {
    setConfigKey('llm.provider', provider);
    setConfigKey('llm.model', model);

    const existingKey = getStoredApiKey(provider);
    if (!existingKey) {
      console.log(chalk.yellow(`\nNo API key found for ${PROVIDER_LABELS[provider]}.`));
      const apiKey = await promptApiKey(PROVIDER_LABELS[provider]);
      saveApiKeyForProvider(provider, apiKey);
      console.log(chalk.green('✓ API key saved'));
    } else {
      console.log(chalk.dim(`API key already saved for ${PROVIDER_LABELS[provider]}.`));
    }

    console.log(chalk.green(`\n✓ Provider : ${PROVIDER_LABELS[provider]}`));
    console.log(chalk.green(`✓ Model    : ${model}`));
  }
}
