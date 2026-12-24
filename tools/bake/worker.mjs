// Fil de calcul : attend un ordre { kernel, count, block, arg }, puis prend des blocs dans un compteur atomique partagé.
import { parentPort, workerData } from 'node:worker_threads';
import { kernels } from './integrate.mjs';
const K = kernels(workerData.S), next = workerData.next;
parentPort.on('message', ({ kernel, count, block, arg }) => {
  for (;;) {
    const i = Atomics.add(next, 0, block);
    if (i >= count) break;
    K[kernel](i, Math.min(count, i + block), arg);
  }
  parentPort.postMessage(kernel);
});
