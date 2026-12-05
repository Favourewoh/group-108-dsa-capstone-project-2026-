class QueueNode {
  constructor(value) {
    this.value = value;
    this.next = null;
  }
}

export class Queue {
  #head = null;
  #tail = null;
  #size = 0;

  get size() {
    return this.#size;
  }

  enqueue(value) {
    const node = new QueueNode(value);
    if (this.#tail === null) {
      this.#head = node;
      this.#tail = node;
    } else {
      this.#tail.next = node;
      this.#tail = node;
    }
    this.#size += 1;
    return this.#size;
  }

  dequeue() {
    if (this.#head === null) {
      return undefined;
    }
    const removed = this.#head;
    this.#head = removed.next;
    if (this.#head === null) {
      this.#tail = null;
    }
    removed.next = null;
    this.#size -= 1;
    return removed.value;
  }

  peek() {
    return this.#head ? this.#head.value : undefined;
  }

  toArray() {
    const items = [];
    let current = this.#head;
    while (current !== null) {
      items.push(current.value);
      current = current.next;
    }
    return items;
  }
}