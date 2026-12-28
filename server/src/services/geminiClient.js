const REQUEST_TIMEOUT_MS = 20000;

const sanitizeProviderMessage = (message, apiKey) => {
    if (typeof message !== "string") return undefined;

    return message
        .replaceAll(apiKey, "[REDACTED]")
        .replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]")
        .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED]")
        .replace(
            /((?:api[_-]?key|authorization|token)\s*[:=]\s*)[^\s,;]+/gi,
            "$1[REDACTED]"
        )
        .replace(/[\r\n\t]+/g, " ")
        .slice(0, 300);
};

class GeminiClientError extends Error {
    constructor(statusCode, message, code) {
        super(message);
        this.name = "GeminiClientError";
        this.statusCode = statusCode;
        this.code = code;
    }
}

const generateJsonContent = async (
    {
        prompt,
        systemInstruction,
        temperature = 0.2,
    },
    { fetchImpl = globalThis.fetch, timeoutMs = REQUEST_TIMEOUT_MS } = {}
) => {
    const apiKey = process.env.GEMINI_API_KEY;
    const model = process.env.GEMINI_MODEL;
    if (!apiKey || !model) {
        throw new GeminiClientError(
            503,
            "Gemini API is not configured. Set GEMINI_API_KEY and GEMINI_MODEL on the server.",
            "MISSING_CONFIGURATION"
        );
    }

    if (typeof fetchImpl !== "function") {
        throw new GeminiClientError(
            503,
            "This Node.js runtime does not support native fetch; Node.js 18 or newer is required.",
            "FETCH_UNAVAILABLE"
        );
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    let providerResponse;
    try {
        response = await fetchImpl(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "x-goog-api-key": apiKey,
                },
                body: JSON.stringify({
                    systemInstruction: {
                        parts: [{ text: systemInstruction }],
                    },
                    contents: [{ parts: [{ text: prompt }] }],
                    generationConfig: {
                        responseMimeType: "application/json",
                        temperature,
                    },
                }),
                signal: controller.signal,
            }
        );

        if (!response.ok) {
            let providerError;
            try {
                providerError = await response.json();
            } catch {
                providerError = null;
            }

            const errorDetails = providerError?.error;
            console.error("Gemini provider request failed:", {
                httpStatus: response.status,
                providerStatus:
                    typeof errorDetails?.status === "string"
                        ? sanitizeProviderMessage(errorDetails.status, apiKey)
                        : undefined,
                providerCode:
                    typeof errorDetails?.code === "number" ||
                    typeof errorDetails?.code === "string"
                        ? errorDetails.code
                        : undefined,
                providerMessage: sanitizeProviderMessage(
                    errorDetails?.message,
                    apiKey
                ),
            });

            throw new GeminiClientError(
                502,
                "The Gemini provider returned an error.",
                "PROVIDER_ERROR"
            );
        }

        providerResponse = await response.json();
    } catch (error) {
        if (error instanceof GeminiClientError) throw error;
        if (controller.signal.aborted) {
            throw new GeminiClientError(
                504,
                "The Gemini request timed out. Please try again.",
                "PROVIDER_TIMEOUT"
            );
        }
        throw new GeminiClientError(
            502,
            response
                ? "The Gemini provider returned an invalid response."
                : "The Gemini provider could not be reached.",
            response ? "INVALID_PROVIDER_RESPONSE" : "PROVIDER_UNAVAILABLE"
        );
    } finally {
        clearTimeout(timeout);
    }

    const text = providerResponse?.candidates?.[0]?.content?.parts
        ?.map((part) => part.text || "")
        .join("")
        .trim();
    if (!text) {
        throw new GeminiClientError(
            502,
            "The Gemini provider returned no content.",
            "EMPTY_PROVIDER_RESPONSE"
        );
    }

    try {
        return JSON.parse(text);
    } catch {
        throw new GeminiClientError(
            502,
            "The Gemini provider returned invalid JSON.",
            "INVALID_PROVIDER_JSON"
        );
    }
};

module.exports = {
    generateJsonContent,
    GeminiClientError,
};
