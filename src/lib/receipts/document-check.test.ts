import { afterEach, describe, expect, it, vi } from "vitest";

import {
  decideDocumentStatus,
  heuristicDocumentCheck,
  openRouterModelCandidates,
  parseDocumentVerdict,
  resolveDocumentCheckConfig,
  verifyReceiptDocument,
} from "./document-check";

describe("heuristicDocumentCheck", () => {
  it("rejects a resume", () => {
    const result = heuristicDocumentCheck(
      "Curriculum Vitae\nWork Experience\nEducation\nTechnical Skills\nReferences",
    );
    expect(result.isReceipt).toBe(false);
    expect(result.documentType).toBe("resume");
    expect(result.confidence).toBeGreaterThanOrEqual(0.55);
  });

  it("rejects an academic marksheet", () => {
    const result = heuristicDocumentCheck(
      "STATEMENT OF MARKS\nSemester III\nRoll No 21CS1042\nExamination Result",
    );
    expect(result.isReceipt).toBe(false);
    expect(result.documentType).toBe("marksheet");
  });

  it("rejects an identity document", () => {
    const result = heuristicDocumentCheck(
      "Aadhaar\nGovernment of India\nPermanent Account Number",
    );
    expect(result.isReceipt).toBe(false);
    expect(result.documentType).toBe("id_card");
  });

  it("rejects a quotation", () => {
    const result = heuristicDocumentCheck("QUOTATION\nQuote No 88\nProforma Invoice");
    expect(result.isReceipt).toBe(false);
    expect(result.documentType).toBe("quotation");
  });

  it("accepts a tax invoice with multiple receipt signals", () => {
    const result = heuristicDocumentCheck(
      "TAX INVOICE\nGSTIN 27ABCDE1234F1Z5\nGrand Total Rs 1,200.00\nAmount Paid\nUPI",
    );
    expect(result.isReceipt).toBe(true);
    expect(["tax_invoice", "payment_confirmation", "cash_receipt"]).toContain(result.documentType);
    expect(result.confidence).toBeGreaterThanOrEqual(0.55);
  });

  it("returns inconclusive for empty text", () => {
    const result = heuristicDocumentCheck("");
    expect(result.isReceipt).toBeNull();
    expect(result.documentType).toBe("unknown");
    expect(result.confidence).toBe(0);
  });

  it("returns inconclusive for unrelated text", () => {
    const result = heuristicDocumentCheck("The quick brown fox jumps over the lazy dog.");
    expect(result.isReceipt).toBeNull();
  });

  it("returns inconclusive for a single weak receipt signal", () => {
    const result = heuristicDocumentCheck("Please find the total attached.");
    expect(result.isReceipt).toBeNull();
  });
});

describe("parseDocumentVerdict", () => {
  it("parses fenced JSON and normalises the label", () => {
    const verdict = parseDocumentVerdict(
      '```json\n{"isReceipt": false, "documentType": "Resume / CV", "confidence": 0.92, "reason": "It is a CV.", "signals": ["Work Experience"]}\n```',
    );
    expect(verdict.isReceipt).toBe(false);
    expect(verdict.documentType).toBe("resume_cv");
    expect(verdict.documentLabel).toBe("Resume Cv");
    expect(verdict.confidence).toBeCloseTo(0.92);
    expect(verdict.signals).toEqual(["Work Experience"]);
  });

  it("clamps confidence into 0..1 and defaults it when missing", () => {
    const high = parseDocumentVerdict({ isReceipt: true, confidence: 4 });
    expect(high.confidence).toBe(1);
    const missing = parseDocumentVerdict({ isReceipt: true });
    expect(missing.confidence).toBe(0.5);
  });

  it("provides a default reason and label", () => {
    const verdict = parseDocumentVerdict({ isReceipt: false, documentType: "id_card" });
    expect(verdict.documentLabel).toBe("Id Card");
    expect(verdict.reason.length).toBeGreaterThan(0);
  });

  it("throws when isReceipt is missing", () => {
    expect(() => parseDocumentVerdict({ documentType: "resume" })).toThrow(/isReceipt/);
  });

  it("throws when there is no JSON object", () => {
    expect(() => parseDocumentVerdict("not json at all")).toThrow();
  });

  it("caps the number of signals at five", () => {
    const verdict = parseDocumentVerdict({
      isReceipt: true,
      signals: ["a", "b", "c", "d", "e", "f", "g"],
    });
    expect(verdict.signals).toHaveLength(5);
  });
});

describe("decideDocumentStatus", () => {
  it("verifies anything the model marks as a receipt", () => {
    expect(decideDocumentStatus({ isReceipt: true, confidence: 0.2 }, 0.55)).toBe("VERIFIED");
  });

  it("rejects a non-receipt at or above the threshold", () => {
    expect(decideDocumentStatus({ isReceipt: false, confidence: 0.55 }, 0.55)).toBe("REJECTED");
    expect(decideDocumentStatus({ isReceipt: false, confidence: 0.9 }, 0.55)).toBe("REJECTED");
  });

  it("leaves a low-confidence non-receipt unverified", () => {
    expect(decideDocumentStatus({ isReceipt: false, confidence: 0.3 }, 0.55)).toBe("UNVERIFIED");
  });
});

describe("resolveDocumentCheckConfig", () => {
  it("falls back to heuristics when no key is configured", () => {
    const config = resolveDocumentCheckConfig({});
    expect(config.provider).toBe("heuristic");
    expect(config.apiKey).toBeNull();
  });

  it("uses Gemini by default when its key is present", () => {
    const config = resolveDocumentCheckConfig({ GEMINI_API_KEY: "g-key" });
    expect(config.provider).toBe("gemini");
    expect(config.model).toBe("gemini-2.5-flash");
    expect(config.apiKey).toBe("g-key");
  });

  it("prefers Gemini over OpenAI in auto mode", () => {
    const config = resolveDocumentCheckConfig({ GEMINI_API_KEY: "g-key", OPENAI_API_KEY: "o-key" });
    expect(config.provider).toBe("gemini");
  });

  it("uses OpenAI when only its key is present", () => {
    const config = resolveDocumentCheckConfig({ OPENAI_API_KEY: "o-key" });
    expect(config.provider).toBe("openai");
    expect(config.model).toBe("gpt-4o-mini");
  });

  it("uses OpenRouter with the free vision model when only its key is present", () => {
    const config = resolveDocumentCheckConfig({ OPENROUTER_API_KEY: "or-key" });
    expect(config.provider).toBe("openrouter");
    expect(config.model).toBe("google/gemma-4-31b-it:free");
    expect(config.apiKey).toBe("or-key");
  });

  it("prefers Gemini, then OpenAI, then OpenRouter in auto mode", () => {
    expect(
      resolveDocumentCheckConfig({ GEMINI_API_KEY: "g", OPENAI_API_KEY: "o", OPENROUTER_API_KEY: "r" }).provider,
    ).toBe("gemini");
    expect(resolveDocumentCheckConfig({ OPENAI_API_KEY: "o", OPENROUTER_API_KEY: "r" }).provider).toBe("openai");
    expect(resolveDocumentCheckConfig({ OPENROUTER_API_KEY: "r" }).provider).toBe("openrouter");
  });

  it("honours OPENROUTER_MODEL and falls back to heuristics without an OpenRouter key", () => {
    const config = resolveDocumentCheckConfig({
      OPENROUTER_API_KEY: "or-key",
      OPENROUTER_MODEL: "google/gemma-4-26b-a4b-it:free",
    });
    expect(config.model).toBe("google/gemma-4-26b-a4b-it:free");
    expect(resolveDocumentCheckConfig({ RECEIPT_AI_PROVIDER: "openrouter" }).provider).toBe("heuristic");
  });

  it("honours an explicit model override", () => {
    const config = resolveDocumentCheckConfig({ GEMINI_API_KEY: "g-key", RECEIPT_AI_MODEL: "gemini-2.5-pro" });
    expect(config.model).toBe("gemini-2.5-pro");
  });

  it("falls back to heuristics when the requested provider has no key", () => {
    expect(resolveDocumentCheckConfig({ RECEIPT_AI_PROVIDER: "gemini" }).provider).toBe("heuristic");
    expect(resolveDocumentCheckConfig({ RECEIPT_AI_PROVIDER: "openai" }).provider).toBe("heuristic");
  });

  it("supports disabling the gate", () => {
    expect(resolveDocumentCheckConfig({ RECEIPT_AI_PROVIDER: "none" }).provider).toBe("none");
    expect(resolveDocumentCheckConfig({ RECEIPT_AI_ENABLED: "false" }).provider).toBe("none");
  });

  it("forces heuristics when explicitly requested even with a key", () => {
    const config = resolveDocumentCheckConfig({ RECEIPT_AI_PROVIDER: "heuristic", GEMINI_API_KEY: "g-key" });
    expect(config.provider).toBe("heuristic");
    expect(config.apiKey).toBeNull();
  });

  it("clamps the timeout and threshold", () => {
    const low = resolveDocumentCheckConfig({ RECEIPT_AI_TIMEOUT_MS: "100", RECEIPT_AI_REJECT_CONFIDENCE: "-1" });
    expect(low.timeoutMs).toBe(3000);
    expect(low.rejectThreshold).toBe(0);

    const high = resolveDocumentCheckConfig({ RECEIPT_AI_TIMEOUT_MS: "999999", RECEIPT_AI_REJECT_CONFIDENCE: "5" });
    expect(high.timeoutMs).toBe(45_000);
    expect(high.rejectThreshold).toBe(1);
  });

  it("reads fail-closed mode", () => {
    expect(resolveDocumentCheckConfig({ RECEIPT_AI_FAIL_CLOSED: "true" }).failClosed).toBe(true);
    expect(resolveDocumentCheckConfig({}).failClosed).toBe(false);
  });
});

describe("verifyReceiptDocument (mocked providers)", () => {
  const input = {
    buffer: Buffer.from("fake-image-bytes"),
    mimeType: "image/jpeg",
    fileName: "document.jpg",
  };

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function mockGeminiText(text: string) {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("rejects a non-receipt returned by Gemini", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    vi.stubEnv("RECEIPT_AI_PROVIDER", "gemini");
    const fetchMock = mockGeminiText(
      JSON.stringify({
        isReceipt: false,
        documentType: "resume",
        documentLabel: "Resume / CV",
        confidence: 0.97,
        reason: "It is a curriculum vitae.",
        signals: ["Work Experience"],
      }),
    );

    const verdict = await verifyReceiptDocument({ ...input, ocrText: "TAX INVOICE Total Paid" });
    expect(verdict.status).toBe("REJECTED");
    expect(verdict.provider).toBe("gemini");
    expect(verdict.model).toBe("gemini-2.5-flash");
    expect(verdict.documentType).toBe("resume");
    expect(verdict.isReceipt).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("verifies a receipt returned by Gemini", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    vi.stubEnv("RECEIPT_AI_PROVIDER", "gemini");
    mockGeminiText(
      JSON.stringify({
        isReceipt: true,
        documentType: "tax_invoice",
        documentLabel: "Tax invoice",
        confidence: 0.93,
        reason: "Vendor invoice with GSTIN and total.",
        signals: ["Shree Decorators", "Grand Total", "GSTIN"],
      }),
    );

    const verdict = await verifyReceiptDocument(input);
    expect(verdict.status).toBe("VERIFIED");
    expect(verdict.provider).toBe("gemini");
    expect(verdict.signals).toContain("Shree Decorators");
  });

  it("calls OpenAI when configured and sends a data URL image", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    vi.stubEnv("RECEIPT_AI_PROVIDER", "openai");
    const fetchMock = vi.fn(async (_url: string, init: { body: string }) => {
      const body = JSON.parse(init.body);
      const imagePart = body.messages[1].content.find((part: { type: string }) => part.type === "image_url");
      expect(imagePart.image_url.url).toMatch(/^data:image\/jpeg;base64,/);
      return {
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({ isReceipt: true, documentType: "cash_receipt", confidence: 0.8 }),
              },
            },
          ],
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    const verdict = await verifyReceiptDocument(input);
    expect(verdict.status).toBe("VERIFIED");
    expect(verdict.provider).toBe("openai");
    expect(verdict.model).toBe("gpt-4o-mini");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("calls OpenRouter with the free vision model and parses its JSON reply", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "or-test-key");
    vi.stubEnv("OPENROUTER_MODEL", "");
    vi.stubEnv("RECEIPT_AI_PROVIDER", "openrouter");
    const calls: Array<{ url: string; init: { headers: Record<string, string>; body: string } }> = [];
    const fetchMock = vi.fn(async (url: string, init: { headers: Record<string, string>; body: string }) => {
      calls.push({ url, init });
      return {
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content:
                  '```json\n{"isReceipt": false, "documentType": "resume", "documentLabel": "Resume / CV", "confidence": 0.95, "reason": "It is a CV.", "signals": ["Work Experience"]}\n```',
              },
            },
          ],
        }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    const verdict = await verifyReceiptDocument({ ...input, ocrText: "TAX INVOICE Grand Total Paid" });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(calls[0].init.headers.Authorization).toBe("Bearer or-test-key");
    expect(calls[0].init.headers["X-Title"]).toBe("VeriFund");
    const body = JSON.parse(calls[0].init.body);
    expect(body.model).toBe("google/gemma-4-31b-it:free");
    const imagePart = body.messages[1].content.find((part: { type: string }) => part.type === "image_url");
    expect(imagePart.image_url.url).toMatch(/^data:image\/jpeg;base64,/);
    expect(verdict.status).toBe("REJECTED");
    expect(verdict.provider).toBe("openrouter");
    expect(verdict.model).toBe("google/gemma-4-31b-it:free");
    expect(verdict.documentType).toBe("resume");
  });

  it("routes PDFs on OpenRouter to the heuristic fallback instead of failing the upload", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "or-test-key");
    vi.stubEnv("RECEIPT_AI_PROVIDER", "openrouter");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(() => {});

    const verdict = await verifyReceiptDocument({
      buffer: Buffer.from("pdf-bytes"),
      mimeType: "application/pdf",
      fileName: "receipt.pdf",
      ocrText: "TAX INVOICE GSTIN Grand Total Amount Paid",
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(verdict.provider).toBe("heuristic");
    expect(verdict.reason).toContain("OpenRouter vision models accept image files only");
    expect(verdict.status).toBe("VERIFIED");
  });

  it("treats an OpenRouter error payload as a failed call", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "or-test-key");
    vi.stubEnv("RECEIPT_AI_PROVIDER", "openrouter");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ error: { message: "Provider returned error", code: 502 } }),
      })),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});

    const verdict = await verifyReceiptDocument({ ...input, ocrText: "" });
    expect(verdict.provider).toBe("heuristic");
    expect(verdict.status).toBe("UNVERIFIED");
    expect(verdict.reason).toContain("Provider returned error");
  });

  it("orders OpenRouter free fallback models behind the configured model", () => {
    const free = openRouterModelCandidates("google/gemma-4-31b-it:free", {});
    expect(free[0]).toBe("google/gemma-4-31b-it:free");
    expect(new Set(free).size).toBe(free.length);
    expect(free).toContain("openrouter/free");
    expect(openRouterModelCandidates(null, { OPENROUTER_FALLBACK: "false" })).toEqual([
      "google/gemma-4-31b-it:free",
    ]);
    // A paid/custom primary is not silently cascaded to free endpoints unless listed explicitly.
    expect(openRouterModelCandidates("openai/gpt-4o-mini", {})).toEqual(["openai/gpt-4o-mini"]);
    expect(
      openRouterModelCandidates("openai/gpt-4o-mini", { OPENROUTER_FALLBACK_MODELS: "x/y:free" }),
    ).toEqual(["openai/gpt-4o-mini", "x/y:free"]);
  });

  it("falls back to the next free OpenRouter model when one is rate-limited", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "or-test-key");
    vi.stubEnv("OPENROUTER_MODEL", "");
    vi.stubEnv("RECEIPT_AI_PROVIDER", "openrouter");
    const models: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: { body: string }) => {
        const body = JSON.parse(init.body);
        models.push(body.model);
        if (models.length === 1) {
          return {
            ok: false,
            status: 429,
            text: async () => '{"error":{"message":"rate-limited upstream"}}',
          };
        }
        return {
          ok: true,
          json: async () => ({
            choices: [
              {
                message: {
                  content:
                    '{"isReceipt": true, "documentType": "tax_invoice", "documentLabel": "Tax invoice", "confidence": 0.93, "reason": "GST invoice with total.", "signals": ["GSTIN", "Grand Total"]}',
                },
              },
            ],
          }),
        };
      }),
    );
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const verdict = await verifyReceiptDocument({ ...input, ocrText: "" });
    expect(models).toHaveLength(2);
    expect(models[0]).toBe("google/gemma-4-31b-it:free");
    expect(models[1]).toBe("google/gemma-4-26b-a4b-it:free");
    expect(verdict.status).toBe("VERIFIED");
    expect(verdict.provider).toBe("openrouter");
    expect(verdict.model).toBe("google/gemma-4-26b-a4b-it:free");
  });

  it("summarises a multi-model OpenRouter outage readably", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "or-test-key");
    vi.stubEnv("OPENROUTER_MODEL", "");
    vi.stubEnv("RECEIPT_AI_PROVIDER", "openrouter");
    let call = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        call++;
        if (call % 2 === 1) {
          return {
            ok: false,
            status: 429,
            text: async () =>
              '{"error":{"message":"Provider returned error","code":429,"metadata":{"raw":"google/gemma-4-31b-it:free is temporarily rate-limited upstream. Please retry shortly."}}}',
          };
        }
        return {
          ok: false,
          status: 503,
          text: async () =>
            '{"error":{"message":"Provider returned error","code":503,"metadata":{"raw":"{\\"error\\":{\\"message\\":\\"content safety screening is temporarily unavailable\\"}}"}}}',
        };
      }),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});

    const verdict = await verifyReceiptDocument({
      ...input,
      ocrText: "RESUME Curriculum Vitae Work Experience",
    });
    expect(call).toBe(6);
    expect(verdict.provider).toBe("heuristic");
    expect(verdict.status).toBe("REJECTED");
    expect(verdict.reason).toContain(
      "OpenRouter free models are unavailable right now (6 tried: HTTP 429 on 3 models, HTTP 503 on 3 models",
    );
    expect(verdict.reason).toContain("content safety screening is temporarily unavailable");
    expect(verdict.reason).not.toContain("metadata");
  });

  it("stops immediately on OpenRouter auth errors instead of trying other models", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "bad-key");
    vi.stubEnv("RECEIPT_AI_PROVIDER", "openrouter");
    const fetchMock = vi.fn(async () => ({
      ok: false,
      status: 401,
      text: async () => '{"error":{"message":"No auth credentials found"}}',
    }));
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(() => {});

    const verdict = await verifyReceiptDocument({ ...input, ocrText: "" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(verdict.provider).toBe("heuristic");
    expect(verdict.reason).toContain("OpenRouter API returned 401");
  });

  it("falls back to heuristics when the AI call fails", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    vi.stubEnv("RECEIPT_AI_PROVIDER", "gemini");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network down"); }));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const verdict = await verifyReceiptDocument({
      ...input,
      ocrText: "RESUME Curriculum Vitae Work Experience Technical Skills",
    });
    expect(verdict.status).toBe("REJECTED");
    expect(verdict.provider).toBe("heuristic");
    expect(verdict.reason).toContain("network down");
  });

  it("rejects on AI failure in fail-closed mode", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    vi.stubEnv("RECEIPT_AI_PROVIDER", "gemini");
    vi.stubEnv("RECEIPT_AI_FAIL_CLOSED", "true");
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 503, text: async () => "unavailable" })));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const verdict = await verifyReceiptDocument({ ...input, ocrText: "TAX INVOICE Grand Total Paid" });
    expect(verdict.status).toBe("REJECTED");
    expect(verdict.provider).toBe("gemini");
    expect(verdict.reason).toContain("fail-closed");
  });

  it("skips the gate when provider is none", async () => {
    vi.stubEnv("RECEIPT_AI_PROVIDER", "none");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const verdict = await verifyReceiptDocument(input);
    expect(verdict.status).toBe("UNVERIFIED");
    expect(verdict.provider).toBe("none");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
