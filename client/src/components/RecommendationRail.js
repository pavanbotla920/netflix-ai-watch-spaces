import React from "react";

const h = React.createElement;

function RecommendationRail({
    recommendations = [],
    loading = false,
    error = "",
    onRetry = () => {},
}) {
    let content;

    if (loading) {
        content = h(
            "p",
            { className: "recommendation-state", role: "status", "aria-live": "polite" },
            "Loading recommendations…"
        );
    } else if (error) {
        content = h(
            "div",
            { className: "recommendation-state recommendation-error", role: "alert" },
            h("p", null, error),
            h(
                "button",
                { className: "refresh-button", type: "button", onClick: onRetry },
                "Try again"
            )
        );
    } else if (recommendations.length === 0) {
        content = h(
            "p",
            { className: "recommendation-state", role: "status" },
            "No recommendations yet. Keep watching to build your viewing history."
        );
    } else {
        content = h(
            "div",
            { className: "recommendation-rail-list", "aria-label": "Recommended titles" },
            recommendations.map((recommendation) => {
                const matchPercent = Math.round(recommendation.score * 100);
                return h(
                    "article",
                    {
                        className: "recommendation-card",
                        key: recommendation.titleId,
                    },
                    h(
                        "div",
                        { className: "recommendation-card-top" },
                        h("span", { className: "recommendation-label" }, "FOR YOU"),
                        h(
                            "span",
                            {
                                className: "recommendation-score",
                                "aria-label": `Match score ${matchPercent} percent`,
                            },
                            `${matchPercent}% match`
                        )
                    ),
                    h("h3", null, recommendation.name),
                    recommendation.genres.length > 0
                        ? h(
                            "ul",
                            {
                                className: "recommendation-genres",
                                "aria-label": "Genres",
                            },
                            recommendation.genres.map((genre, index) =>
                                h(
                                    "li",
                                    {
                                        className: "recommendation-genre",
                                        key: `${genre}-${index}`,
                                    },
                                    genre
                                )
                            )
                        )
                        : null,
                    h("p", { className: "recommendation-explanation" }, recommendation.explanation)
                );
            })
        );
    }

    return h(
        "section",
        {
            className: "recommendation-section",
            "aria-labelledby": "recommendations-heading",
        },
        h(
            "div",
            { className: "recommendation-heading" },
            h(
                "div",
                null,
                h("p", { className: "section-kicker" }, "FOR YOUR NEXT WATCH"),
                h("h2", { id: "recommendations-heading" }, "Recommended for you")
            )
        ),
        content
    );
}

export { RecommendationRail };
export default RecommendationRail;
