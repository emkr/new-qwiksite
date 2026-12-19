function workspaceContent({ entries, removed }) {
  return JSON.stringify({
    entries: entries.map(({ key, value: { collapsed, ...value } }) => ({ key, value })),
    removed,
  });
}

export class WorkspaceHistory {
  #undo = [];
  #redo = [];
  #current;
  #lastTextEdit;

  get canUndo() { return this.#undo.length > 0; }
  get canRedo() { return this.#redo.length > 0; }

  synchronize(snapshot) {
    this.#current = snapshot;
  }

  record(snapshot, editor, now) {
    if (this.#current && workspaceContent(this.#current) !== workspaceContent(snapshot)) {
      if (!editor || this.#lastTextEdit?.editor !== editor || now - this.#lastTextEdit.time > 800) {
        this.#undo.push(this.#current);
        if (this.#undo.length > 50) this.#undo.shift();
      }
      this.#lastTextEdit = editor ? { editor, time: now } : undefined;
      this.#redo.length = 0;
    }
    this.synchronize(snapshot);
  }

  undo(snapshot) { return this.#move(this.#undo, this.#redo, snapshot); }
  redo(snapshot) { return this.#move(this.#redo, this.#undo, snapshot); }

  #move(from, to, snapshot) {
    const target = from.pop();
    if (!target) return undefined;
    to.push(snapshot);
    this.#lastTextEdit = undefined;
    return target;
  }
}
