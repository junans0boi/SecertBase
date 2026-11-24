import assert from 'node:assert/strict';
import test from 'node:test';
import { checkAnswer, createBombGameState, getRandomQuiz, isTimeUp, passBomb } from '../src/bomb-engine.js';

test('createBombGameState: 첫 플레이어가 폭탄을 들고 기간은 ms로 저장된다', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 5_000 });
  const g = createBombGameState(['A', 'B'], 20);
  assert.equal(g.currentPlayer, 'A');
  assert.equal(g.duration, 20_000);
  assert.equal(g.startTime, 5_000);
  assert.equal(g.passCount, 0);
});

test('isTimeUp: 정확히 기간이 지난 시점부터 true', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  const g = createBombGameState(['A', 'B'], 10);
  t.mock.timers.tick(9_999);
  assert.equal(isTimeUp(g), false);
  t.mock.timers.tick(1);
  assert.equal(isTimeUp(g), true);
});

test('passBomb: 번갈아 넘기고 새 문제를 낸다', () => {
  const g = createBombGameState(['A', 'B']);
  passBomb(g);
  assert.equal(g.currentPlayer, 'B');
  passBomb(g);
  assert.equal(g.currentPlayer, 'A');
  assert.equal(g.passCount, 2);
  assert.ok(g.currentQuiz.question);
});

test('checkAnswer는 대소문자·공백을 무시한다', () => {
  assert.equal(checkAnswer(' Seoul ', ['서울', 'seoul']), true);
  assert.equal(checkAnswer('busan', ['서울', 'seoul']), false);
});

test('getRandomQuiz: 알 수 없는 분류는 general 풀로 대체된다', () => {
  const q = getRandomQuiz('nope');
  assert.equal(q.category, 'nope');
  assert.ok(q.question && q.answer);
});
