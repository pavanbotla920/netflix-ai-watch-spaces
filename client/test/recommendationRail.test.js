import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import RecommendationRail from "../src/components/RecommendationRail.js";

const recommendation = {
    titleId: "title-1",
    name: "A Quiet Mystery",
    genres: ["Drama", "Mystery"],
    score: 0.82,
    explanation: "Matches genres in your viewing history: Drama.",
};

const renderRail = (props) =>
    renderToStaticMarkup(React.createElement(RecommendationRail, props));

test("recommendation rail renders an accessible loading state", () => {
    const markup = renderRail({ loading: true });

    assert.match(markup, /role="status"/);
    assert.match(markup, /Loading recommendations/);
});

test("recommendation rail renders safe title details and match score", () => {
    const markup = renderRail({ recommendations: [recommendation] });

    assert.match(markup, /A Quiet Mystery/);
    assert.match(markup, /Drama/);
    assert.match(markup, /Mystery/);
    assert.match(markup, /82% match/);
    assert.match(markup, /Matches genres in your viewing history/);
});

test("recommendation rail explains an empty result without mock titles", () => {
    const markup = renderRail({ recommendations: [] });

    assert.match(markup, /role="status"/);
    assert.match(markup, /No recommendations yet/);
    assert.doesNotMatch(markup, /A Quiet Mystery/);
});

test("recommendation rail shows API errors and a retry action", () => {
    const markup = renderRail({
        error: "Recommendations are temporarily unavailable.",
        onRetry: () => {},
    });

    assert.match(markup, /role="alert"/);
    assert.match(markup, /temporarily unavailable/);
    assert.match(markup, /Try again/);
});
