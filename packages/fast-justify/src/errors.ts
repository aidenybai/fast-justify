export class InvalidInputError extends RangeError {
  constructor(message: string) {
    super(message);
    this.name = "InvalidInputError";
  }
}
