/**
 * VS Code makes one step of undo of every edit an extension makes, and has
 * no way to add to the step before. Lateral sends the text after each pause
 * in typing, so that the file is up to date, and a pause may come within a
 * step (see undo-step.ts in the editor). This remembers which states of the
 * file are only a part of the way through a step: undo and redo go on from
 * there until they are at the end of one.
 *
 * A state is known by how many edits led to it, and by its length, so a
 * miscount cannot do harm: at worst, undo stops within a step.
 */
export class UndoParts {
  private count = 0
  private parts = new Map<number, number>()

  /** The file changed: by an edit, or by undo or redo. */
  changed(by: "edit" | "undo" | "redo") {
    this.count += by === "undo" ? -1 : 1
    // A new state, in place of one that was undone.
    if (by === "edit") this.parts.delete(this.count)
  }

  /** Before an edit: whether it goes on with the step that led to this state. */
  goesOn(length: number, sameStep: boolean) {
    if (sameStep) this.parts.set(this.count, length)
    else this.parts.delete(this.count)
  }

  /** Whether the file is in the middle of a step now. */
  within(length: number): boolean {
    return this.parts.get(this.count) === length
  }
}
