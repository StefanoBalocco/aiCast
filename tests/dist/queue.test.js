import test from 'ava';
import { AsyncQueue } from '#backend/queue.js';
test('AsyncQueue executes a single job', async (t) => {
    const queue = new AsyncQueue();
    const result = await queue.run('job-1', async () => 'done');
    t.is(result, 'done');
});
test('AsyncQueue executes jobs sequentially', async (t) => {
    const queue = new AsyncQueue();
    const order = [];
    const p1 = queue.run('j1', async () => {
        order.push(1);
        await new Promise((r) => setTimeout(r, 20));
        order.push(2);
    });
    const p2 = queue.run('j2', async () => {
        order.push(3);
        await new Promise((r) => setTimeout(r, 10));
        order.push(4);
    });
    await Promise.all([p1, p2]);
    t.deepEqual(order, [1, 2, 3, 4]);
});
test('AsyncQueue deduplicates running job by key', async (t) => {
    const queue = new AsyncQueue();
    let callCount = 0;
    const p1 = queue.run('same', async () => {
        callCount++;
        await new Promise((r) => setTimeout(r, 30));
        return 1;
    });
    const p2 = queue.run('same', async () => {
        callCount++;
        return 2;
    });
    const [r1, r2] = await Promise.all([p1, p2]);
    t.is(r1, 1);
    t.is(r2, 1);
    t.is(callCount, 1);
});
test('AsyncQueue deduplicates queued job by key', async (t) => {
    const queue = new AsyncQueue();
    let callCount = 0;
    const p1 = queue.run('same', async () => {
        callCount++;
        await new Promise((r) => setTimeout(r, 30));
        return 10;
    });
    await new Promise((r) => setTimeout(r, 5));
    const p2 = queue.run('same', async () => {
        callCount++;
        return 20;
    });
    const p3 = queue.run('same', async () => {
        callCount++;
        return 30;
    });
    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    t.is(r1, 10);
    t.is(r2, 10);
    t.is(r3, 10);
    t.is(callCount, 1);
});
test('AsyncQueue does not deduplicate different keys', async (t) => {
    const queue = new AsyncQueue();
    let callCount = 0;
    const p1 = queue.run('a', async () => {
        callCount++;
        await new Promise((r) => setTimeout(r, 10));
        return 1;
    });
    const p2 = queue.run('b', async () => {
        callCount++;
        return 2;
    });
    const [r1, r2] = await Promise.all([p1, p2]);
    t.is(r1, 1);
    t.is(r2, 2);
    t.is(callCount, 2);
});
test('AsyncQueue propagates errors', async (t) => {
    const queue = new AsyncQueue();
    const error = new Error('fail');
    const p1 = queue.run('j1', async () => {
        throw error;
    });
    const caught = await t.throwsAsync(() => p1);
    t.is(caught, error);
});
test('AsyncQueue continues after error', async (t) => {
    const queue = new AsyncQueue();
    const p1 = queue.run('j1', async () => {
        throw new Error('fail');
    });
    await t.throwsAsync(() => p1);
    const result = await queue.run('j2', async () => 'ok');
    t.is(result, 'ok');
});
test('Two AsyncQueue instances run concurrently', async (t) => {
    const q1 = new AsyncQueue();
    const q2 = new AsyncQueue();
    const order = [];
    const p1 = q1.run('a', async () => {
        order.push('q1-start');
        await new Promise((r) => setTimeout(r, 30));
        order.push('q1-end');
        return 'a';
    });
    const p2 = q2.run('b', async () => {
        order.push('q2-start');
        await new Promise((r) => setTimeout(r, 10));
        order.push('q2-end');
        return 'b';
    });
    await Promise.all([p1, p2]);
    t.true(order.indexOf('q2-end') < order.indexOf('q1-end'));
});
test('AsyncQueue handles many concurrent requests', async (t) => {
    const queue = new AsyncQueue();
    const order = [];
    const promises = [];
    const cL1 = 5;
    for (let iL1 = 0; iL1 < cL1; iL1++) {
        const idx = iL1;
        promises.push(queue.run(`j${iL1}`, async () => {
            order.push(idx);
            await new Promise((r) => setTimeout(r, 5));
            return idx;
        }));
    }
    await Promise.all(promises);
    t.is(order.length, 5);
    t.deepEqual(order, [0, 1, 2, 3, 4]);
});
test('AsyncQueue exposes running and pending counts', async (t) => {
    const queue = new AsyncQueue();
    t.is(queue.running, false);
    t.is(queue.pending, 0);
    const blocker = queue.run('blocker', async () => {
        await new Promise((r) => setTimeout(r, 50));
    });
    await new Promise((r) => setTimeout(r, 5));
    t.is(queue.running, true);
    const p2 = queue.run('second', async () => 'ok');
    t.is(queue.pending, 1);
    await blocker;
    await p2;
    t.is(queue.running, false);
    t.is(queue.pending, 0);
});
test('AsyncQueue returns typed values from run()', async (t) => {
    const queue = new AsyncQueue();
    const numResult = await queue.run('num', async () => 42);
    t.is(numResult, 42);
    const strResult = await queue.run('str', async () => 'hello');
    t.is(strResult, 'hello');
    const objResult = await queue.run('obj', async () => ({ a: 1 }));
    t.deepEqual(objResult, { a: 1 });
});
//# sourceMappingURL=queue.test.js.map