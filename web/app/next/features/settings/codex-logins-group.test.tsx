// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ICodexLogin } from '@/next/features/settings/codex-logins-api';
import CodexLoginsGroup, { CodexLoginCard } from '@/next/features/settings/codex-logins-group';
import { pinLocale } from '@/next/i18n';

beforeAll(() => pinLocale('ru'));
afterEach(cleanup);

const second: ICodexLogin = { id: 'ab12', name: 'Рабочий', profile: 'cx-ab12', account: 'work@example.com' };
const empty: ICodexLogin = { id: 'cd34', name: 'Личный', profile: 'cx-cd34', account: '' };

describe('CodexLoginsGroup', () => {
  it('draws nothing until the list is read', () => {
    const { container } = render(
      <CodexLoginsGroup logins={null} full={false} onAdd={async () => null} renderLogin={() => null} />,
    );
    expect(container.innerHTML).toBe('');
  });

  it('adds a sign-in by its name and keeps the words of a refusal', async () => {
    const onAdd = vi
      .fn<(name: string) => Promise<string | null>>()
      .mockResolvedValueOnce('Такое название уже есть');
    render(<CodexLoginsGroup logins={[]} full={false} onAdd={onAdd} renderLogin={() => null} />);
    const field = screen.getByLabelText('Название входа') as HTMLInputElement;
    fireEvent.change(field, { target: { value: '  Рабочий ' } });
    await act(async () => {
      fireEvent.click(screen.getByText('Добавить вход'));
    });
    expect(onAdd).toHaveBeenCalledWith('Рабочий');
    expect(screen.getByText('Такое название уже есть')).toBeTruthy();
    expect(field.value).toBe('  Рабочий ');
    onAdd.mockResolvedValueOnce(null);
    await act(async () => {
      fireEvent.click(screen.getByText('Добавить вход'));
    });
    expect(field.value).toBe('');
  });

  it('offers no more sign-ins when the machine keeps as many as it can', () => {
    render(
      <CodexLoginsGroup
        logins={[second]}
        full
        onAdd={async () => null}
        renderLogin={(l) => <i key={l.id} />}
      />,
    );
    expect(screen.queryByText('Добавить вход')).toBeNull();
  });
});

describe('CodexLoginCard', () => {
  it('says whose plan a sign-in holds, or that it is not signed in', () => {
    render(
      <>
        <CodexLoginCard login={second} onRename={async () => null} onRemove={async () => null}>
          <i />
        </CodexLoginCard>
        <CodexLoginCard login={empty} onRename={async () => null} onRemove={async () => null}>
          <i />
        </CodexLoginCard>
      </>,
    );
    expect(screen.getByText('work@example.com')).toBeTruthy();
    expect(screen.getByText('Вход не выполнен')).toBeTruthy();
  });

  it('removes only after a second press', async () => {
    const onRemove = vi.fn(async () => null);
    render(
      <CodexLoginCard login={second} onRename={async () => null} onRemove={onRemove}>
        <i />
      </CodexLoginCard>,
    );
    fireEvent.click(screen.getByText('Удалить'));
    expect(onRemove).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByText('Точно удалить? Вместе с историей чатов этого входа'));
    });
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('renames with the typed name', async () => {
    const onRename = vi.fn(async () => null);
    render(
      <CodexLoginCard login={second} onRename={onRename} onRemove={async () => null}>
        <i />
      </CodexLoginCard>,
    );
    fireEvent.click(screen.getByLabelText('Переименовать'));
    fireEvent.change(screen.getByLabelText('Название входа'), { target: { value: 'Команда' } });
    await act(async () => {
      fireEvent.click(screen.getByText('Сохранить'));
    });
    expect(onRename).toHaveBeenCalledWith('Команда');
  });
});
