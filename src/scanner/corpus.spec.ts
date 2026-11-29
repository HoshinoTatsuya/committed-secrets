import { scanText } from './scan-text';

/**
 * A corpus of leak forms: 36 forms that must be a finding, and 12 forms
 * that must not be a finding (placeholders, substitutions, proper
 * storage). EVERY form has a pair: "finds" with a fake secret, "does not
 * touch" with the same form with a placeholder, a substitution or an encrypted
 * value. Without the second half a form would check "red on everything".
 *
 * The values are assembled at runtime: a literal in this file would be found by the gate itself.
 */
const j = (...parts: string[]): string => parts.join('');
const b64 = (text: string): string => Buffer.from(text).toString('base64');
/** A fake value with entropy. */
const R = j('Zq8vR2mT7x', 'Lp4Kd9Wn3B', 'c6Hf1Jy5Ug0Q');
const TAIL = j('aB3dE5fG7h', 'J9kL1mN2pQ', '4rS6tU8vW0xY2z4A');
const PEM_HEAD = (kind: string): string => j('-----BEGIN ', kind, 'PRIVATE KEY-----');

interface Form {
  readonly name: string;
  readonly path: string;
  /** A text with a secret and the finding key (exactly one finding). */
  readonly found: string;
  readonly key: string;
  /** The same form without a secret: not a single finding. */
  readonly quiet: string;
}

/** 36 forms found by the audit corpus; the misses of version 0.4.0 are marked. */
const LEAKS: Form[] = [
  {
    name: 'AWS secret in .env',
    path: 'deploy/a.env',
    found: `AWS_SECRET_ACCESS_KEY=${R}abcd1234`,
    key: 'AWS_SECRET_ACCESS_KEY',
    quiet: 'AWS_SECRET_ACCESS_KEY=${AWS_SECRET_ACCESS_KEY}',
  },
  {
    name: 'AWS id in code',
    path: 'src/aws.ts',
    found: `const id = '${j('AKIA', 'Q3N7XZ2LK5PMW8RT')}';`,
    key: 'token AWS',
    quiet: `const id = '${j('AKIA', 'Q3N7XZ2LK5PMW8')}';`,
  },
  {
    name: 'GitLab in a git URL',
    path: 'ci/x.sh',
    found: `git clone https://oauth2:${j('glpat-', 'aB3dE5fG7hJ9kL1mN2pQ')}@gitlab.example.com/r.git`,
    key: 'token GitLab',
    quiet: 'git clone https://oauth2:${GITLAB_TOKEN}@gitlab.example.com/r.git',
  },
  {
    name: 'GitHub in export',
    path: 'ci/x.sh',
    found: `export GITHUB_TOKEN=${j('ghp_', TAIL)}`,
    key: 'GITHUB_TOKEN',
    quiet: 'export GITHUB_TOKEN="$(cat /run/secrets/gh)"',
  },
  {
    name: 'Slack in code',
    path: 'src/slack.ts',
    found: `const t = '${j('xoxb-', '123456789012-1234567890123-', 'aB3dE5fG7hJ9kL1mN2pQ4rS')}';`,
    key: 'token Slack',
    quiet: 'const t = process.env.SLACK_TOKEN;',
  },
  // A 0.4.0 miss: the tail is shorter than 24.
  {
    name: 'Stripe sk_live_',
    path: 'src/pay.ts',
    found: `stripe('${j('sk_', 'live_', 'aB3dE5fG7hJ9kL1mN2pQ4rS')}')`,
    key: 'token Stripe',
    quiet: `stripe('${j('sk_', 'test_', 'aB3dE5fG7hJ9kL1mN2pQ4rS')}')`,
  },
  {
    name: 'Google API',
    path: 'src/g.ts',
    found: `key: '${j('AIza', 'SyA1bC2dE3fG4hI5jK6lM7nO8pQ9rS0tU1v')}'`,
    key: 'token Google',
    quiet: 'key: process.env.GOOGLE_KEY',
  },
  {
    name: 'OpenSSH key',
    path: 'deploy/id_rsa',
    found: `${PEM_HEAD('OPENSSH ')}\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQ\n-----END OPENSSH PRIVATE KEY-----`,
    key: 'PEM',
    quiet: '-----BEGIN OPENSSH PUBLIC KEY-----\nAAAAB3NzaC1yc2E\n-----END OPENSSH PUBLIC KEY-----',
  },
  {
    name: 'RSA key',
    path: 'deploy/k.pem',
    found: `${PEM_HEAD('RSA ')}\nMIIEpAIBAAKCAQEA1b2C3d4E5f6G7h8I9j0K\n-----END RSA PRIVATE KEY-----`,
    key: 'PEM',
    quiet: '-----BEGIN CERTIFICATE-----\nMIIEpAIBAAKCAQEA1b2C3d4E5f6G7h8I9j0K\n-----END CERTIFICATE-----',
  },
  {
    name: 'a password in a DB URL',
    path: 'src/db.ts',
    found: `const url = 'postgres://app:${R}@db.internal:5432/app';`,
    key: 'url',
    quiet: 'const url = `postgres://app:${password}@db.internal:5432/app`;',
  },
  {
    name: 'compose: environment list',
    path: 'deploy/compose.yml',
    found: `    environment:\n      - POSTGRES_PASSWORD=${R}`,
    key: 'POSTGRES_PASSWORD',
    quiet: '    environment:\n      - POSTGRES_PASSWORD=${POSTGRES_PASSWORD:?missing}',
  },
  {
    name: 'compose: map environment',
    path: 'deploy/compose.yml',
    found: `    environment:\n      REDIS_PASSWORD: "${R}"`,
    key: 'REDIS_PASSWORD',
    quiet: '    environment:\n      REDIS_PASSWORD: "${REDIS_PASSWORD}"',
  },
  // A 0.4.0 miss: a directive separated by a space.
  {
    name: 'redis.conf requirepass',
    path: 'deploy/redis.conf',
    found: `requirepass ${R}`,
    key: 'requirepass',
    quiet: '# requirepass foobared',
  },
  {
    name: '.npmrc _authToken',
    path: '.npmrc',
    found: `//npm.example.com/:_authToken=${j('npm_', TAIL)}`,
    key: '_authToken',
    quiet: '//npm.example.com/:_authToken=${NPM_TOKEN}',
  },
  {
    name: 'Dockerfile ENV',
    path: 'deploy/Dockerfile',
    found: `ENV DB_PASSWORD=${R}`,
    key: 'DB_PASSWORD',
    quiet: 'ENV DB_PASSWORD=${DB_PASSWORD}',
  },
  {
    name: 'Dockerfile ARG',
    path: 'deploy/Dockerfile',
    found: `ARG NPM_TOKEN=${R}`,
    key: 'NPM_TOKEN',
    quiet: 'ARG NPM_TOKEN',
  },
  // A 0.4.0 miss: base64 PEM in `*-data`.
  {
    name: 'kubeconfig client-key-data',
    path: 'deploy/kubeconfig',
    found: `    client-key-data: ${b64(`${PEM_HEAD('RSA ')}\nMIIEpAIBAAKCAQEA`)}`,
    key: 'client-key-data',
    quiet: `    client-certificate-data: ${b64('-----BEGIN CERTIFICATE-----\nMIIEpAIBAAKCAQEA')}`,
  },
  // A 0.4.0 miss: base64 "login:password".
  {
    name: 'Docker config.json auth',
    path: 'deploy/docker-config.json',
    found: `{"auths":{"cr.example.com":{"auth":"${b64(`json_key:${R}`)}"}}}`,
    key: 'auth',
    quiet: `{"auths":{"cr.example.com":{"auth":"${b64('user:password')}"}}}`,
  },
  {
    name: 'tfvars',
    path: 'infra/main.tfvars',
    found: `db_password = "${R}"`,
    key: 'db_password',
    quiet: 'db_password = var.db_password',
  },
  {
    name: 'toml',
    path: 'config/app.toml',
    found: `password = "${R}"`,
    key: 'password',
    quiet: 'password = "changeme"',
  },
  {
    name: 'ini',
    path: 'config/app.ini',
    found: `password=${R}`,
    key: 'password',
    quiet: 'password=%(DB_PASSWORD)s',
  },
  {
    name: 'json',
    path: 'config/app.json',
    found: `{ "db": { "password": "${R}" } }`,
    key: 'password',
    quiet: '{ "db": { "password": "" } }',
  },
  {
    name: 'properties',
    path: 'config/app.properties',
    found: `spring.datasource.password=${R}`,
    key: 'spring.datasource.password',
    quiet: 'spring.datasource.password=${DB_PASSWORD}',
  },
  {
    name: 'JWT under a key',
    path: 'src/jwt.ts',
    found: `const token = '${j('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9', '.eyJzdWIiOiIxMjM0NTY3ODkwIn0.', TAIL)}';`,
    key: 'token',
    quiet: 'const token = jwt.sign(payload, process.env.JWT_SECRET);',
  },
  {
    name: 'YC OAuth y0_',
    path: 'deploy/yc.sh',
    found: `YC_TOKEN=${j('y0_', 'AgAAAAAB3dE5fG7hJ9kL1mN2pQ4rS6tU8vW0xY2z4A')}`,
    key: 'YC_TOKEN',
    quiet: 'YC_TOKEN=$(yc iam create-token)',
  },
  // A 0.4.0 miss: the positional value of `config set token`.
  {
    name: 'yc config set token t1.',
    path: 'deploy/yc.sh',
    found: `yc config set token ${j('t1.', '9euelZqLmZ2RjpWQk5yZmZuWjM7v')}`,
    key: 'token',
    quiet: 'yc config set token "$YC_TOKEN"',
  },
  {
    name: 'YC service account key',
    path: 'deploy/sa.json',
    found: `{"id":"aje1","private_key":"PLEASE DO NOT REMOVE THIS LINE! Yandex.Cloud SA Key ID <x>\\n${PEM_HEAD('')}\\nMIIEvQ\\n-----END PRIVATE KEY-----\\n"}`,
    key: 'PEM',
    quiet: '{"id":"aje1","public_key":"-----BEGIN PUBLIC KEY-----\\nMIIBIj\\n-----END PUBLIC KEY-----\\n"}',
  },
  {
    name: 'Python',
    path: 'src/x.py',
    found: `password = '${R}'`,
    key: 'password',
    quiet: "password = os.environ['DB_PASSWORD']",
  },
  {
    name: 'Go',
    path: 'src/x.go',
    found: `const apiKey = "${R}"`,
    key: 'apiKey',
    quiet: 'apiKey := os.Getenv("API_KEY")',
  },
  // A 0.4.0 miss: `curl -u login:password`.
  {
    name: 'curl -u in CI',
    path: 'ci/.gitlab-ci.yml',
    found: `  script:\n    - curl -u admin:${R} https://nexus.example.com`,
    key: 'curl -u',
    quiet: '  script:\n    - curl -u "admin:${NEXUS_PASSWORD}" https://nexus.example.com',
  },
  {
    name: 'X-Api-Key',
    path: 'src/h.ts',
    found: `headers: { 'X-Api-Key': '${R}' }`,
    key: 'X-Api-Key',
    quiet: "headers: { 'X-Api-Key': apiKey }",
  },
  {
    name: 'Basic in a header',
    path: 'src/h.ts',
    found: `Authorization: 'Basic ${b64(`admin:${R}`)}'`,
    key: 'Authorization',
    quiet: `Authorization: 'Basic ${b64('user:password')}'`,
  },
  // A 0.4.0 miss: a glued variable name.
  {
    name: 'PGPASSWORD before a command',
    path: 'deploy/run.sh',
    found: `PGPASSWORD='${R}' psql -h db`,
    key: 'PGPASSWORD',
    quiet: 'PGPASSWORD="$DB_PASSWORD" psql -h db',
  },
  // A 0.4.0 miss: a short command flag.
  {
    name: 'sshpass -p',
    path: 'deploy/run.sh',
    found: `sshpass -p '${R}' ssh host`,
    key: 'sshpass -p',
    quiet: 'sshpass -e ssh host',
  },
  // A 0.4.0 miss: a YAML tag.
  {
    name: 'YAML !!str',
    path: 'deploy/app.yaml',
    found: `  password: !!str ${R}`,
    key: 'password',
    quiet: '  password: !!str ${DB_PASSWORD}',
  },
  // A 0.4.0 miss: a literal inside a call.
  {
    name: 'hex in Buffer.from',
    path: 'src/k.ts',
    found: `const secret = Buffer.from('${Buffer.from(R).toString('hex')}', 'hex');`,
    key: 'secret',
    quiet: "const secret = Buffer.from(process.env.SECRET_HEX ?? '', 'hex');",
  },
];

/** 12 forms that must not be a finding; next to each is the same form with a real secret. */
const SAFE: Form[] = [
  {
    name: 'placeholder in .env.example',
    path: 'deploy/a.env.example',
    quiet: 'DB_PASSWORD=changeme',
    found: `DB_PASSWORD=${R}`,
    key: 'DB_PASSWORD',
  },
  {
    name: 'substitution in compose',
    path: 'deploy/compose.yml',
    quiet: '      - POSTGRES_PASSWORD=${POSTGRES_PASSWORD}',
    found: `      - POSTGRES_PASSWORD=\${POSTGRES_PASSWORD:-${R}}`,
    key: 'POSTGRES_PASSWORD',
  },
  // A 0.4.0 miss (the other side): `?? 'literal'` is a finding.
  {
    name: 'env ?? empty',
    path: 'src/c.ts',
    quiet: "password: process.env.DB_PASSWORD ?? ''",
    found: `password: process.env.DB_PASSWORD ?? '${R}'`,
    key: 'password',
  },
  {
    name: 'placeholder <…> in YAML',
    path: 'deploy/app.yaml',
    quiet: '  password: <your-password>',
    found: `  password: ${R}`,
    key: 'password',
  },
  // In a spec it is a finding too: the fixture list exempts it, not the scanner.
  {
    name: 'description in a spec',
    path: 'src/c.spec.ts',
    quiet: "const password = 'test-password';",
    found: `const password = '${R}';`,
    key: 'password',
  },
  // A 0.4.0 false finding: SOPS.
  {
    name: 'SOPS ENC[…]',
    path: 'deploy/secrets.sops.yaml',
    quiet: 'password: ENC[AES256_GCM,data:abc,iv:def,tag:ghi,type:str]',
    found: `password: ${R}`,
    key: 'password',
  },
  {
    name: 'README prose',
    path: 'README.md',
    quiet: 'Set `DB_PASSWORD=...` in the environment.',
    found: `\`\`\`bash\nDB_PASSWORD=${R}\n\`\`\``,
    key: 'DB_PASSWORD',
  },
  {
    name: 'field name',
    path: 'src/x.ts',
    quiet: "const passwordField = 'password';",
    found: `const passwordText = '${R}';`,
    key: 'passwordText',
  },
  // A 0.4.0 miss (the other side): `name`/`value` of Kubernetes env is a finding.
  {
    name: 'k8s secretKeyRef',
    path: 'deploy/k8s.yaml',
    quiet:
      '        - name: DB_PASSWORD\n          valueFrom:\n            secretKeyRef: { name: db, key: password }',
    found: `        - name: DB_PASSWORD\n          value: ${R}`,
    key: 'DB_PASSWORD',
  },
  {
    name: 'integrity sha512',
    path: 'package-lock.json',
    quiet: `"integrity": "sha512-${R}${R}=="`,
    found: `"password": "${R}"`,
    key: 'password',
  },
  {
    name: 'uuid',
    path: 'src/x.ts',
    quiet: "const uuid = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';",
    found: "const uuid = 'postgres://u:3f2504e0@h';",
    key: 'url',
  },
  {
    name: 'sha256',
    path: 'src/x.ts',
    quiet: "const sha = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';",
    found: "const shaSecret = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';",
    key: 'shaSecret',
  },
];

/** The found keys and report lines of a form. */
const scan = (path: string, text: string) => scanText(path, `${text}\n`, new Set(['changeme']));

describe('leak form corpus', () => {
  it('the sample did not degenerate: 36 leak forms and 12 safe ones, the names are unique', () => {
    expect(LEAKS).toHaveLength(36);
    expect(SAFE).toHaveLength(12);
    const names = [...LEAKS, ...SAFE].map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
  });

  describe.each([
    ['leak', LEAKS],
    ['safe form', SAFE],
  ])('%s', (_group, forms) => {
    it.each(forms.map((form) => [form.name, form] as const))(
      '%s: finds exactly one, with the key',
      (_name, form) => {
        const findings = scan(form.path, form.found);
        expect(findings.map(({ key }) => key)).toEqual([form.key]);
      },
    );

    it.each(forms.map((form) => [form.name, form] as const))(
      '%s: the same form without a secret: silence',
      (_name, form) => {
        expect(scan(form.path, form.quiet).map(({ report }) => report)).toEqual([]);
      },
    );
  });

  it('the value does not get into the report in any form: neither raw, nor base64, nor hex', () => {
    const reports = [...LEAKS, ...SAFE].flatMap((form) =>
      scan(form.path, form.found).map(({ report }) => report),
    );
    const text = reports.join('\n');
    expect(reports.length).toBe(48);
    for (const shape of [R, b64(R), Buffer.from(R).toString('hex'), TAIL, b64(`admin:${R}`)]) {
      expect(text).not.toContain(shape);
    }
  });
});
