import { GateHarness } from '../testing/gate-harness';
import { EXIT_CODE } from './exit-code.constant';
import { runGate } from './run-gate';
import { valueText } from './value-text';

const STRANGE = [
  ['without a prototype', (): unknown => Object.create(null)],
  [
    'with a throwing toString',
    (): unknown => ({
      toString: () => {
        throw new Error('toString');
      },
    }),
  ],
  [
    'with a throwing Symbol.toPrimitive',
    (): unknown => ({
      [Symbol.toPrimitive]: () => {
        throw new Error('toPrimitive');
      },
    }),
  ],
] as const;

describe('valueText: the text of a thrown value does not throw', () => {
  it('a value without a prototype gives the object tag', () => {
    expect(valueText(Object.create(null))).toBe('[object Object]');
  });

  it('a throwing toString gives message if it is a string', () => {
    const value = {
      message: 'original reason',
      toString: () => {
        throw new Error('toString');
      },
    };
    expect(valueText(value)).toBe('original reason');
  });

  it('a throwing Symbol.toPrimitive gives the object tag', () => {
    const value = {
      [Symbol.toPrimitive]: () => {
        throw new Error('toPrimitive');
      },
    };
    expect(valueText(value)).toBe('[object Object]');
  });

  it('a throwing message getter together with a throwing toString gives the fallback text', () => {
    const value = Object.create(null, {
      message: {
        get: () => {
          throw new Error('message');
        },
      },
    });
    expect(valueText(value)).toBe('[value without text]');
  });

  it('an ordinary error gives "Name: message"', () => {
    expect(valueText(new TypeError('bad argument'))).toBe('TypeError: bad argument');
  });

  it('a string and undefined behave like String()', () => {
    expect(valueText('text')).toBe('text');
    expect(valueText(undefined)).toBe('undefined');
  });
});

/**
 * A refusal whose `String()` throws reaches the "the gate could not
 * check" branch: the answer must stay code 2 with a text, not a TypeError instead of
 * the original refusal.
 */
describe('runGate: a refusal with a "strange" value gives a clear refusal, not a TypeError', () => {
  let repo = '';

  beforeEach(() => {
    repo = GateHarness.repo('secrets-strange-');
    GateHarness.write(repo, 'a.ts', '\n');
    GateHarness.git(repo, 'add', '-A');
  });

  afterEach(() => {
    GateHarness.remove(repo);
  });

  it.each(STRANGE)(
    'writing the summary threw a value %s: code 2 and the reason in the text',
    async (_label, make) => {
      const errors: string[] = [];
      const code = await runGate([], repo, {
        out: () => {
          throw make();
        },
        err: (line) => errors.push(line),
      });
      expect(code).toBe(EXIT_CODE.broken);
      expect(errors).toEqual(['REFUSED (the gate could not check): [object Object]']);
    },
  );
});
