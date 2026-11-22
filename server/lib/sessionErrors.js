export class SessionServiceError extends Error {
    constructor(status, message) {
        super(message);
        this.name = "SessionServiceError";
        this.status = status;
    }
}
