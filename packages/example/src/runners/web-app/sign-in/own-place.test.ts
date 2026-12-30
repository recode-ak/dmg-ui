import { describe, expect, it } from 'bun:test';
import { ownPlace } from './own-place';

const ORIGINS = ['https://school.example', 'http://127.0.0.1:8787'];
const ROOT = 'https://school.example/';
const place = (address: string | null) => ownPlace(address, ORIGINS);

describe('ownPlace', () => {
  it('свой источник — тот же адрес целиком, без имени и пароля', () => {
    expect(place('https://school.example/tasks?page=2#three')).toBe(
      'https://school.example/tasks?page=2#three',
    );
    expect(place('http://127.0.0.1:8787/tasks')).toBe(
      'http://127.0.0.1:8787/tasks',
    );
    expect(place('https://me:secret@school.example/tasks')).toBe(
      'https://school.example/tasks',
    );
  });

  it('путь с двумя косыми — полный адрес своего источника', () => {
    expect(place('https://school.example//evil.example/x')).toBe(
      'https://school.example//evil.example/x',
    );
    expect(place('https://school.example/\\evil.example')).toBe(
      'https://school.example//evil.example',
    );
  });

  it.each([
    null,
    '',
    '/tasks',
    '//evil.example',
    '/\\evil.example',
    'https://evil.example/tasks',
    'http://school.example/tasks',
    'https://school.example.evil.example/',
    'https://school.example@evil.example/',
    'javascript:alert(1)',
    'data:text/html,x',
    'blob:https://school.example/x',
    'https://school.example/_x',
    'https://school.example/_enter/out?why=lost',
  ])('%p — корень первого источника', (address) => {
    expect(place(address)).toBe(ROOT);
  });

  it('длина до 1024: ровно — годится, 1025 — корень', () => {
    const fits = `${ROOT}${'a'.repeat(1024 - ROOT.length)}`;

    expect(place(fits)).toBe(fits);
    expect(place(`${fits}a`)).toBe(ROOT);
  });

  it('длина считается по адресу, который уйдёт в Location', () => {
    expect(place(`${ROOT}${'я'.repeat(400)}`)).toBe(ROOT);
  });
});
