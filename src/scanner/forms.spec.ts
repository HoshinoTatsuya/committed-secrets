import { scanText } from './scan-text';

/**
 * The 0.5.0 forms beyond the corpus: commands and flags, AUTH/PASS variables in an assignment
 * position, YAML structure, encrypted storage, XML, `=>`, default literals
 * in code, the key dictionary. Every form has a pair: "finds" with
 * the finding key and "does not touch": the same form without a secret or a similar form
 * where the value is not a secret.
 */
const j = (...parts: string[]): string => parts.join('');
const b64 = (text: string): string => Buffer.from(text).toString('base64');
const R = j('Zq8vR2mT7x', 'Lp4Kd9Wn3B');
/** sha256 of an empty string: a hash kind in documentation examples. */
const HEX64 = j('e3b0c44298fc1c149afbf4c8996fb924', '27ae41e4649b934ca495991b7852b855');

/** [name, path, text with a secret, finding keys, the same path without a secret]. */
const FORMS: Array<[name: string, path: string, found: string, keys: string[], quiet: string]> = [
  // N3: a Redis password in compose: as a command string, a client variable, the exec form, a healthcheck.
  [
    '--requirepass in command',
    'docker-compose.yml',
    `    command: redis-server --requirepass "${R}"`,
    ['--requirepass'],
    '    command: redis-server --requirepass "${REDIS_PASSWORD}"',
  ],
  [
    'REDISCLI_AUTH in environment',
    'docker-compose.yml',
    `      - REDISCLI_AUTH=${R}`,
    ['REDISCLI_AUTH'],
    '      - REDISCLI_AUTH=${REDIS_PASSWORD}',
  ],
  [
    'REDISCLI_AUTH as a map',
    'docker-compose.yml',
    `      REDISCLI_AUTH: ${R}`,
    ['REDISCLI_AUTH'],
    '      REDISCLI_AUTH: ${REDIS_PASSWORD:?missing}',
  ],
  [
    'exec form command',
    'docker-compose.yml',
    `    command: ["redis-server", "--requirepass", "${R}"]`,
    ['--requirepass'],
    '    command: ["redis-server", "--requirepass", "$REDIS_PASSWORD"]',
  ],
  [
    'exec form without quotes',
    'docker-compose.yml',
    `    command: [redis-server, --requirepass, ${R}]`,
    ['--requirepass'],
    '    command: [redis-server, --appendonly, "yes"]',
  ],
  [
    'healthcheck exec form',
    'docker-compose.yml',
    `      test: ["CMD", "redis-cli", "-a", "${R}", "ping"]`,
    ['redis-cli -a'],
    '      test: ["CMD", "redis-cli", "ping"]',
  ],
  [
    'healthcheck CMD-SHELL',
    'docker-compose.yml',
    `      test: ["CMD-SHELL", "redis-cli -a ${R} ping"]`,
    ['redis-cli -a'],
    '      test: ["CMD-SHELL", "redis-cli -a $$REDIS_PASSWORD ping"]',
  ],
  [
    'healthcheck as a string',
    'docker-compose.yml',
    `      test: redis-cli -a '${R}' ping`,
    ['redis-cli -a'],
    '      test: redis-cli -a "$REDIS_PASSWORD" ping',
  ],
  [
    'YAML list line by line',
    'k8s/redis.yaml',
    `        args:\n          - --requirepass\n          - ${R}`,
    ['--requirepass'],
    '        args:\n          - --requirepass\n          - $(REDIS_PASSWORD)',
  ],
  // Command flags tied to the command.
  [
    'docker login -p',
    'ci/push.sh',
    `docker login -u ci -p ${R} registry.example.com`,
    ['docker login -p'],
    'docker run -p 8080:80 -u app image',
  ],
  [
    'login of another program is not a registry',
    'ci/push.sh',
    `podman login -p ${R} registry.example.com`,
    ['podman login -p'],
    'devserver login -p 3000',
  ],
  [
    '--password-stdin is not a value',
    'ci/push.sh',
    `echo "$PW" | docker login --password-stdin -u ci ${R}`.replace(R, 'registry.example.com'),
    [],
    'docker login --password-stdin registry.example.com',
  ],
  [
    'mysql -pPASSWORD glued',
    'deploy/db.sh',
    `mysql -uroot -p${R} app`,
    ['mysql -p'],
    'mysql -uroot -p application_database',
  ],
  [
    '--password= of any command',
    'deploy/db.sh',
    `mysqldump --password=${R} app`,
    ['--password'],
    'mysqldump --password="$DB_PASSWORD" app',
  ],
  [
    '--no-password is not a value',
    'deploy/db.sh',
    `psql --no-password ${j('application', '_database')}`,
    [],
    'psql --no-password -h db',
  ],
  [
    '--token-file is a path',
    'deploy/db.sh',
    'vault login --token-file /run/secrets/vault_token_file',
    [],
    'vault login --token-file ./vault-token-file',
  ],
  [
    'curl -H Bearer',
    'ci/x.sh',
    `curl -H "Authorization: Bearer ${R}" https://api.example.com`,
    ['Authorization'],
    'curl -H "Authorization: Bearer $API_TOKEN" https://api.example.com',
  ],
  [
    'curl --header X-Api-Key',
    'ci/x.sh',
    `curl --header "X-Api-Key: ${R}" https://api.example.com`,
    ['X-Api-Key'],
    'curl --header "Content-Type: application/json" https://api.example.com',
  ],
  [
    'openssl pass:',
    'deploy/certs.sh',
    `openssl pkcs12 -export -passout pass:${R} -out a.p12`,
    ['pass'],
    'openssl pkcs12 -export -passout env:P12_PASSWORD -out a.p12',
  ],
  [
    'ldapsearch -w',
    'deploy/ldap.sh',
    `ldapsearch -x -D cn=admin -w ${R}`,
    ['ldapsearch -w'],
    'ldapsearch -x -D cn=admin -W',
  ],
  [
    'docker run -e',
    'deploy/run.sh',
    `docker run -e POSTGRES_PASSWORD=${R} postgres`,
    ['POSTGRES_PASSWORD'],
    'docker run -e POSTGRES_PASSWORD postgres',
  ],
  [
    'kubectl --from-literal',
    'deploy/run.sh',
    `kubectl create secret generic db --from-literal=password=${R}`,
    ['password'],
    'kubectl create secret generic db --from-file=password=./db-password.txt',
  ],
  [
    'mount -o user,password',
    'src/mount.ts',
    `execSync('mount -t cifs -o username=app,password=${R} //h/s /mnt');`,
    ['password'],
    "execSync('mount -t cifs -o credentials=/root/.smb //h/s /mnt');",
  ],
  [
    'smbclient -U user%pass',
    'deploy/run.sh',
    `smbclient //h/s -U app%${R}`,
    ['smbclient -U'],
    'smbclient //h/s -U app',
  ],
  [
    'a command in a code string',
    'src/backup.ts',
    `execSync('sshpass -p ${R} ssh backup@host');`,
    ['sshpass -p'],
    'execSync(`sshpass -p ${password} ssh backup@host`);',
  ],
  [
    'an argument array in code',
    'src/backup.ts',
    `spawn('redis-cli', ['-a', '${R}', 'ping']);`,
    ['redis-cli -a'],
    "spawn('redis-cli', ['-a', password, 'ping']);",
  ],
  [
    'a command in Markdown inline code',
    'docs/ops.md',
    `Check: \`redis-cli -a ${R} ping\``,
    ['redis-cli -a'],
    'Check: `redis-cli -a <password> ping`',
  ],
  // Glued names and the key dictionary.
  ['MYSQL_PWD', 'deploy/run.sh', `MYSQL_PWD=${R} mysql app`, ['MYSQL_PWD'], 'PWD=build-workspace'],
  [
    'PASSWORD_STDIN is a method, not a value',
    'deploy/app.env',
    `DB_PASSWORD=${R}`,
    ['DB_PASSWORD'],
    'PASSWORD_STDIN=from-pipeline-file',
  ],
  [
    'ENCRYPTION_KEY',
    'deploy/app.env',
    `ENCRYPTION_KEY=${R}`,
    ['ENCRYPTION_KEY'],
    'CACHE_KEY=users-by-email-v2',
  ],
  ['SIGNING_KEY', 'deploy/app.env', `SIGNING_KEY=${R}`, ['SIGNING_KEY'], 'PRIMARY_KEY=account_identifier'],
  [
    '.npmrc _auth',
    '.npmrc',
    `//npm.example.com/:_auth=${b64(`ci:${R}`)}`,
    ['_auth'],
    '//npm.example.com/:_auth=${NPM_AUTH}',
  ],
  ['BASIC_AUTH', 'deploy/app.env', `BASIC_AUTH=admin:${R}`, ['BASIC_AUTH'], 'AUTH_PROVIDER=keycloak-realm'],
  [
    'auth in code is not a secret',
    'src/a.ts',
    `const accessTokenSecret = '${R}';`,
    ['accessTokenSecret'],
    "const auth = 'oauth2-client-credentials';",
  ],
  // Default literals in code.
  [
    'get(KEY, literal)',
    'src/config.ts',
    `const db = config.get('DB_PASSWORD', '${R}');`,
    ['DB_PASSWORD'],
    "const host = config.get('DB_HOST', 'database.internal');",
  ],
  [
    'getenv Python',
    'src/settings.py',
    `secret_key = os.getenv("SECRET_KEY", "${R}")`,
    ['secret_key'],
    'secret_key = os.getenv("SECRET_KEY")',
  ],
  [
    '.default(literal)',
    'src/env.ts',
    `  JWT_SECRET: Joi.string().default('${R}'),`,
    ['JWT_SECRET'],
    '  PORT: Joi.number().default(3000),',
  ],
  [
    'env || literal',
    'src/env.ts',
    `const apiKey = process.env.API_KEY || '${R}';`,
    ['apiKey'],
    "const region = process.env.REGION || 'ru-central1-a';",
  ],
  [
    'import.meta.env ?? literal under a foreign key',
    'src/env.ts',
    `const k = import.meta.env.VITE_API_TOKEN ?? '${R}';`,
    ['VITE_API_TOKEN'],
    "const k = import.meta.env.VITE_API_URL ?? 'https://api.example.com';",
  ],
  // P2: `=>`, XML.
  [
    'PHP =>',
    'config/db.php',
    `    'password' => '${R}',`,
    ['password'],
    "    'password' => env('DB_PASSWORD'),",
  ],
  ['Ruby =>', 'config/db.rb', `  :password => "${R}",`, ['password'], '  :password => ENV["DB_PASSWORD"],'],
  [
    'XML element',
    'config/settings.xml',
    `<password>${R}</password>`,
    ['password'],
    '<password>${env.MAVEN_PASSWORD}</password>',
  ],
  [
    'XML entry key',
    'config/app.xml',
    `<entry key="db.password">${R}</entry>`,
    ['db.password'],
    '<entry key="db.host">database.internal</entry>',
  ],
  [
    '.NET add key/value',
    'web.config',
    `<add key="DbPassword" value="${R}" />`,
    ['DbPassword'],
    '<add key="DbHost" value="database.internal" />',
  ],
  [
    'ECS name/value',
    'deploy/task.json',
    `{ "name": "DB_PASSWORD", "value": "${R}" }`,
    ['DB_PASSWORD'],
    '{ "name": "DB_PASSWORD", "valueFrom": "arn:aws:ssm:x" }',
  ],
  [
    'Maven {encrypted}',
    'config/settings.xml',
    `<password>${R}</password>`,
    ['password'],
    '<password>{COQLCE6DU6GtcS5P=}</password>',
  ],
  // YAML structure.
  [
    'block | as one line',
    'deploy/app.yaml',
    `  password: |\n    ${R}\n  user: app`,
    ['password'],
    '  script: |\n    echo start\n    echo done',
  ],
  [
    'block | multi-line is text',
    'deploy/app.yaml',
    `  password: >-\n    ${R}\n`,
    ['password'],
    '  secret: |\n    {"type":"service_account",\n     "project":"app-production"}',
  ],
  [
    'SealedSecret encryptedData',
    'deploy/sealed.yaml',
    `kind: Secret\ndata:\n  password: ${b64(R)}`,
    ['password'],
    `kind: SealedSecret\nspec:\n  encryptedData:\n    password: ${j('AgBy3i4OJSWK', '+PiTySYZZA2rO43cGDEq')}\n    token: ${j('AgCx9k2LmN', 'pQ7rS1tU3vW5xY7zA9')}\n  template:\n    metadata:\n      name: db`,
  ],
  [
    'age: the key is a secret, the ciphertext is not',
    'deploy/keys.txt',
    j('AGE-SECRET-KEY-1', 'QY7XZ2LK5PMW8RTQY7XZ2LK5PMW8RTQY7XZ2LK5PMW8RTQY7XZ2LK5PMW8RT'.slice(0, 58)),
    ['token age'],
    '-----BEGIN AGE ENCRYPTED FILE-----\nYWdlLWVuY3J5cHRpb24ub3JnL3YxCi0+IFgyNTUxOQ\n-----END AGE ENCRYPTED FILE-----',
  ],
  [
    'CloudFormation !Ref',
    'infra/stack.yaml',
    `      MasterUserPassword: ${R}`,
    ['MasterUserPassword'],
    '      MasterUserPassword: !Ref DbPassword',
  ],
  // Configuration mode by the file name.
  [
    '.bashrc export',
    'home/.bashrc',
    `export GITHUB_TOKEN=${R}`,
    ['GITHUB_TOKEN'],
    'export GITHUB_TOKEN=$(pass show github)',
  ],
  [
    '.netrc',
    'home/.netrc',
    `machine api.example.com login ci password ${R}`,
    ['password'],
    'machine api.example.com login ci',
  ],
  [
    '.pgpass',
    'home/.pgpass',
    `db.internal:5432:app:app:${R}`,
    ['password'],
    'db.internal:5432:*:app:*'.replace(/:\*$/u, ''),
  ],
  ['.my.cnf', 'home/.my.cnf', `password=${R}`, ['password'], 'password='],
  [
    'redis.conf ACL',
    'deploy/redis.conf',
    `user app on >${R} ~* +@all`,
    ['user'],
    'user app on #9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08 ~* +@all',
  ],
  // A double finding: a token in a URL password gives one.
  [
    'token in a URL gives one finding',
    'ci/x.sh',
    `git push https://ci:${j('glpat-', 'aB3dE5fG7hJ9kL1mN2pQ')}@gitlab.example.com/r.git`,
    ['token GitLab'],
    'git push https://ci:${CI_JOB_TOKEN}@gitlab.example.com/r.git',
  ],
  // 0.5.1: a reference to a BuildKit secret by name is not a literal; a literal after `--secret` is a finding.
  [
    'BuildKit --secret id=…,env=… in CI',
    '.gitlab-ci.yml',
    `    - mytool --secret ${R}`,
    ['--secret'],
    '    - docker build --secret id=npm_token,env=NPM_TOKEN -t app .',
  ],
  [
    'BuildKit --secret=id=…,src=…',
    '.gitlab-ci.yml',
    `    - mytool --secret=${R}`,
    ['--secret'],
    '    - docker buildx build --secret=id=npmrc,src=.npmrc --secret "id=pip,source=pip.conf" .',
  ],
  [
    'BuildKit --secret in a Markdown code block',
    'docs/build.md',
    ['```bash', `mytool --secret ${R}`, '```'].join('\n'),
    ['--secret'],
    ['```bash', 'docker build --secret id=npm_token,env=NPM_TOKEN .', '```'].join('\n'),
  ],
  [
    'BuildKit --secret: a key outside the spec is a finding by the key',
    '.gitlab-ci.yml',
    `    - docker build --secret id=npm_token,password=${R} .`,
    ['password'],
    '    - docker build --secret id=npm_token,type=env,env=NPM_TOKEN .',
  ],
  // 0.5.1: an escaped reference to a remote shell variable (`ssh host redis-cli -a \"\$PW\"`) is not a literal.
  [
    'redis-cli -a \\$PW in an ssh command',
    'scripts/smoke-test.sh',
    `ssh "$HOST" redis-cli -a ${R} ping`,
    ['redis-cli -a'],
    'ssh "$HOST" PW=\\$\\(cat /run/secrets/redis\\)\\; redis-cli -a \\"\\$PW\\" ping',
  ],
  [
    'redis-cli -a \\${PW} in an ssh command',
    'scripts/smoke-test.sh',
    `ssh "$HOST" redis-cli -a \\"${R}\\" ping`,
    ['redis-cli -a'],
    'ssh "$HOST" redis-cli -a \\${REDIS_PASSWORD} ping && ssh "$HOST" redis-cli -a \\$PW ping',
  ],
  // 0.5.1: a compose volume "path:path[:mode]": the value is a path, not a secret.
  [
    'compose volume with a mode',
    'docker-compose.yml',
    `      - ./metrics-account-key.json:${R}:ro`,
    ['metrics-account-key.json'],
    '      - ./metrics-account-key.json:/run/secrets/metrics-account-key.json:ro',
  ],
  [
    'compose volume in quotes with modes',
    'docker-compose.yml',
    `      - "./metrics-account-key.json:${R}"`,
    ['metrics-account-key.json'],
    '      - "./metrics-account-key.json:/run/secrets/metrics-account-key.json:ro,z"',
  ],
  [
    'compose volume in a Markdown YAML block',
    'docs/deploy.md',
    ['```yaml', '    volumes:', `      - ./service-account-key.json:${R}`, '```'].join('\n'),
    ['service-account-key.json'],
    [
      '```yaml',
      '    volumes:',
      '      - ./service-account-key.json:/run/secrets/service-account-key.json:ro',
      '```',
    ].join('\n'),
  ],
  [
    'a key inside a key json file',
    'deploy/metrics-account-key.json',
    `{"private_key": "${R}"}`,
    ['private_key'],
    '{"private_key": "/run/secrets/metrics-account-key.json:ro"}',
  ],
  // 0.5.1: false findings in real operation: each has a pair with a real secret in the same position.
  [
    'a constant with SECRET and an identifier value with a version',
    'src/bookmarks/migration.ts',
    `export const TEAM_SECRET_BOOKMARKS_MIGRATION_KEY = 'team-secret-bookmarks-${R}';`,
    ['TEAM_SECRET_BOOKMARKS_MIGRATION_KEY'],
    "export const TEAM_SECRET_BOOKMARKS_MIGRATION_KEY = 'team-secret-bookmarks-v1';",
  ],
  [
    'an SQL column compared with a column',
    'deploy/queries.yml',
    `  where: ON secret_state.secret_id = ${R}`,
    ['secret_state.secret_id'],
    '  where: ON secret_state.secret_id = secrets.id AND secret_state.project_id = $2',
  ],
  [
    'a URL with placeholders in an example comment',
    'src/config/database.ts',
    `// for example postgres://app:${R}@db.internal/app`,
    ['url'],
    '// for example postgres://user:secret@host/db, postgres://app:app@localhost/app',
  ],
  [
    'a URL with a placeholder in code is still a finding',
    'src/config/database.ts',
    "const url = 'postgres://user:secret@host/db';",
    ['url'],
    "const url = 'postgres://user:<password>@host/db';",
  ],
  [
    'sha256 in a JSDoc @example',
    'src/secrets/secret.dto.ts',
    `   * @example secretId: '${R}'`,
    ['secretId'],
    `   * @example secretId: '${HEX64}'`,
  ],
  [
    '64 hex as a key value in code is a finding',
    'src/secrets/client.ts',
    `const apiSecret = '${HEX64}';`,
    ['apiSecret'],
    'const apiSecret = process.env.API_SECRET;',
  ],
  [
    'an AWS key example from documentation',
    'README.md',
    `AWS_ACCESS_KEY_ID=${j('AKIA', '2OGYBAH6QKZXT7NA')}`,
    ['token AWS'],
    [
      'AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE',
      'AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    ].join('\n'),
  ],
  [
    'an AWS secret key example from documentation in .env',
    'deploy/app.env',
    `AWS_SECRET_ACCESS_KEY=${j('wJalrXUtnFEMI/K7MDENG/', 'bPxRfiCYzq8vR2mT7xLp4')}`,
    ['AWS_SECRET_ACCESS_KEY'],
    'AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  ],
];

const keysOf = (path: string, text: string): string[] =>
  scanText(path, `${text}\n`, new Set()).map(({ key }) => key);

describe('0.5.0 forms', () => {
  it('the sample did not degenerate: more than 50 forms, each has a finding or an explicit silence', () => {
    expect(FORMS.length).toBeGreaterThan(50);
    expect(FORMS.filter(([, , , keys]) => keys.length > 0).length).toBeGreaterThan(45);
  });

  it.each(FORMS)('%s: finds exactly what is listed', (_name, path, found, keys) => {
    expect(keysOf(path, found)).toEqual(keys);
  });

  it.each(FORMS)('%s: without a secret, silence', (_name, path, _found, _keys, quiet) => {
    expect(keysOf(path, quiet)).toEqual([]);
  });

  it('the value does not get into the report', () => {
    const reports = FORMS.flatMap(([, path, found]) =>
      scanText(path, `${found}\n`, new Set()).map(({ report }) => report),
    ).join('\n');
    expect(reports).not.toContain(R);
    expect(reports).not.toContain(b64(R));
  });
});
