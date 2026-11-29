import { GateHarness } from '../testing/gate-harness';
import { scanText } from './scan-text';

/**
 * An unquoted value is a secret only in a configuration file; in code it is
 * an expression. The file class decides which form to look for, so every class rule
 * has its own check: the same line in a file of another class is silent.
 */
const { VALUE } = GateHarness;
const BARE = `ENV API_TOKEN=${VALUE}`;
const keysOf = (path: string, text: string): string[] =>
  scanText(path, text, new Set()).map(({ key }) => key);

describe('file class', () => {
  it.each([
    'Dockerfile',
    'deploy/Dockerfile.prod',
    'deploy/api.Dockerfile',
    'deploy/run',
    'deploy/app.conf',
    '.env',
    'deploy/.env.local',
  ])('%s is configuration: an unquoted value is a finding', (path) => {
    expect(keysOf(path, `${BARE}\n`)).toEqual(['API_TOKEN']);
  });

  it.each(['src/a.ts', 'deploy/prod.Dockerfile.md', 'docs/run.md'])(
    '%s is not configuration: an unquoted value is silent',
    (path) => {
      expect(keysOf(path, `${BARE}\n`)).toEqual([]);
    },
  );

  describe('Markdown: a code block is configuration, prose is not', () => {
    it('in prose an unquoted pair is silent, in a ``` block it is a finding', () => {
      expect(keysOf('docs/a.md', `${BARE}\n`)).toEqual([]);
      expect(keysOf('docs/a.md', `\`\`\`bash\n${BARE}\n\`\`\`\n`)).toEqual(['API_TOKEN']);
    });

    it('an indented block opens the same way', () => {
      expect(keysOf('docs/a.md', `   \`\`\`bash\n${BARE}\n   \`\`\`\n`)).toEqual(['API_TOKEN']);
    });

    it('a ~~~ block is a code block too; ``` inside it does not close the block', () => {
      expect(keysOf('docs/a.md', `~~~sh\n${BARE}\n~~~\n`)).toEqual(['API_TOKEN']);
      expect(keysOf('docs/a.md', `~~~\n\`\`\`\n${BARE}\n~~~\n`)).toEqual(['API_TOKEN']);
    });

    it('after the block is closed it is prose again', () => {
      expect(keysOf('docs/a.md', `\`\`\`\n\`\`\`\n${BARE}\n`)).toEqual([]);
    });

    it('``` in a code file is not a block: an unquoted value is silent', () => {
      expect(keysOf('src/a.ts', `\`\`\`\n${BARE}\n\`\`\`\n`)).toEqual([]);
    });
  });
});
