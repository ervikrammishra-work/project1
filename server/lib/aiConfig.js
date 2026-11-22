import { SessionServiceError } from "./sessionErrors.js";

const MODEL_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;

export const getAiConfigStatus = () => {
    const model = process.env.OPENAI_MODEL?.trim();
    return {
        apiKeyConfigured: Boolean(process.env.OPENAI_API_KEY?.trim()),
        modelConfigured: Boolean(model),
        modelSyntaxValid: Boolean(model && MODEL_PATTERN.test(model)),
    };
};

export const getAiConfig = () => {
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    const model = process.env.OPENAI_MODEL?.trim();
    if (!apiKey) {
        const error = new SessionServiceError(
            503,
            "AI is not configured. Set OPENAI_API_KEY on the server.",
        );
        error.aiDiagnostic = { category: "configuration_missing_api_key" };
        throw error;
    }
    if (!model || !MODEL_PATTERN.test(model)) {
        const error = new SessionServiceError(
            503,
            "AI is not configured. Set a valid OPENAI_MODEL on the server.",
        );
        error.aiDiagnostic = { category: "configuration_invalid_model" };
        throw error;
    }
    return { apiKey, model };
};
