import { describe, expect, it } from 'vitest';
import { findBlock, mdBlocks, plainText, replaceBlock } from '@/lib/doc-md-blocks';

const DOC = [
  '# План **выката**',
  '',
  'Первый абзац со [ссылкой](https://example.com) и `кодом`,',
  'переносится на вторую строку.',
  '',
  '- пункт один',
  '- пункт *два*',
  '  с продолжением',
  '',
  '| Сервис | Порт |',
  '| --- | --- |',
  '| шлюз | 8022 |',
  '',
  '```ts',
  'const x = 1;',
  '```',
  '',
  '---',
  '',
  '> Цитата **важная**',
].join('\n');

describe('mdBlocks', () => {
  it('splits headings, paragraphs, each list item, a table, code, a rule and a quote, with their source offsets', () => {
    const blocks = mdBlocks(DOC);
    expect(blocks.map((block) => DOC.slice(block.start, block.end))).toEqual([
      '# План **выката**',
      'Первый абзац со [ссылкой](https://example.com) и `кодом`,\nпереносится на вторую строку.',
      '- пункт один',
      '- пункт *два*\n  с продолжением',
      '| Сервис | Порт |\n| --- | --- |\n| шлюз | 8022 |',
      '```ts\nconst x = 1;\n```',
      '---',
      '> Цитата **важная**',
    ]);
    expect(blocks.map((block) => block.text)).toEqual([
      'план выката',
      'первый абзац со ссылкой и кодом, переносится на вторую строку.',
      'пункт один',
      'пункт два с продолжением',
      'сервис порт шлюз 8022',
      'const x = 1;',
      '',
      'цитата важная',
    ]);
  });

  it('keeps a setext heading together and an unclosed fence to the end', () => {
    const source = 'Заголовок\n---\n\n```\nкод без конца';
    expect(mdBlocks(source).map((block) => source.slice(block.start, block.end))).toEqual([
      'Заголовок\n---',
      '```\nкод без конца',
    ]);
  });
});

describe('findBlock', () => {
  const blocks = mdBlocks(DOC);
  const sourceOf = (shown: string) => {
    const block = findBlock(blocks, shown);
    return block && DOC.slice(block.start, block.end);
  };

  it('finds the block by the text the page shows', () => {
    expect(sourceOf('Первый абзац со ссылкой и кодом,\n  переносится на вторую строку.')).toContain(
      'Первый абзац',
    );
    expect(sourceOf('пункт два с продолжением')).toBe('- пункт *два*\n  с продолжением');
    expect(sourceOf('Цитата важная')).toBe('> Цитата **важная**');
  });

  it('takes the closest block when the page shows a little more or less', () => {
    expect(sourceOf('Сервис Порт шлюз 8022 ')).toContain('| шлюз | 8022 |');
    expect(sourceOf('План выката ¶')).toBe('# План **выката**');
  });

  it('finds nothing for a text that is not in the source', () => {
    expect(findBlock(blocks, 'совсем другой текст без общих слов')).toBeNull();
    expect(findBlock(blocks, '   ')).toBeNull();
  });
});

describe('replaceBlock', () => {
  it('changes only the block', () => {
    const [, paragraph] = mdBlocks(DOC);
    const next = replaceBlock(DOC, paragraph, 'Новый абзац.');
    expect(next.startsWith('# План **выката**\n\nНовый абзац.\n\n- пункт один')).toBe(true);
    expect(next.endsWith('> Цитата **важная**')).toBe(true);
  });
});

describe('plainText', () => {
  it('drops marks but keeps snake_case words and escapes', () => {
    expect(plainText('**жирный** _курсив_ snake_case_name \\*звёздочка')).toBe(
      'жирный курсив snake_case_name *звёздочка',
    );
  });
});
