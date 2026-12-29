const assert = require("node:assert/strict");
const { test } = require("node:test");
const { recommendTitles } = require("../src/services/recommendationScoringService");

const makeTitle = (
    id,
    genres,
    { isPublished = true, durationSeconds = 100 } = {}
) => ({
    _id: id,
    name: `Title ${id}`,
    genres,
    durationSeconds,
    isPublished,
    videoAsset: { provider: "private-provider", assetKey: "private-key" },
});

const makeInteraction = (userId, titleId, values = {}) => ({
    userId,
    titleId,
    watchedSeconds: 100,
    completed: true,
    rating: 5,
    coWatchUserIds: [],
    ...values,
});

test("content scoring uses genre affinity and excludes interacted and unpublished titles", () => {
    const titles = [
        makeTitle("seen", ["Drama"]),
        makeTitle("drama-candidate", ["Drama"]),
        makeTitle("unmatched-candidate", ["Science Fiction"]),
        makeTitle("unpublished-candidate", ["Drama"], { isPublished: false }),
    ];

    const recommendations = recommendTitles({
        userId: "user-a",
        titles,
        interactions: [makeInteraction("user-a", "seen")],
    });

    assert.deepEqual(
        recommendations.map(({ titleId, score }) => ({ titleId, score })),
        [{ titleId: "drama-candidate", score: 1 }]
    );
    assert.match(recommendations[0].explanation, /genres in your viewing history: Drama/);
});

test("content affinity combines watched fraction, completion, and rating", () => {
    const titles = [
        makeTitle("history", ["Drama"]),
        makeTitle("candidate", ["Drama"]),
    ];

    const [recommendation] = recommendTitles({
        userId: "requester",
        titles,
        interactions: [
            makeInteraction("requester", "history", {
                watchedSeconds: 50,
                completed: false,
                rating: 3,
            }),
        ],
    });

    assert.equal(recommendation.score, 0.35);
});

test("hybrid ranking uses the documented 60/40 content and collaborative weights", () => {
    const titles = [
        makeTitle("history-drama", ["Drama"]),
        makeTitle("history-action", ["Action"]),
        makeTitle("hybrid-candidate", ["Drama"]),
    ];
    const interactions = [
        makeInteraction("requester", "history-drama"),
        makeInteraction("requester", "history-action"),
        makeInteraction("similar-user-private-id", "history-drama"),
        makeInteraction("similar-user-private-id", "history-action"),
        makeInteraction("similar-user-private-id", "hybrid-candidate", {
            watchedSeconds: 100,
            completed: false,
            rating: 1,
        }),
    ];

    const [recommendation] = recommendTitles({
        userId: "requester",
        titles,
        interactions,
    });

    assert.equal(recommendation.titleId, "hybrid-candidate");
    assert.equal(recommendation.score, 0.76);
    assert.match(recommendation.explanation, /genres in your viewing history/);
    assert.match(recommendation.explanation, /similar interaction patterns/);
    assert.doesNotMatch(recommendation.explanation, /similar-user-private-id/);
});

test("collaborative-only scoring works when candidates do not match user genres", () => {
    const titles = [
        makeTitle("history-drama", ["Drama"]),
        makeTitle("history-action", ["Action"]),
        makeTitle("candidate-mystery", ["Mystery"]),
    ];
    const interactions = [
        makeInteraction("requester", "history-drama"),
        makeInteraction("requester", "history-action"),
        makeInteraction("neighbor", "history-drama"),
        makeInteraction("neighbor", "history-action"),
        makeInteraction("neighbor", "candidate-mystery"),
    ];

    const [recommendation] = recommendTitles({
        userId: "requester",
        titles,
        interactions,
    });

    assert.equal(recommendation.titleId, "candidate-mystery");
    assert.equal(recommendation.score, 1);
    assert.match(recommendation.explanation, /similar interaction patterns/);
    assert.doesNotMatch(recommendation.explanation, /neighbor/);
});

test("insufficient shared history falls back to content scoring", () => {
    const titles = [
        makeTitle("history-drama", ["Drama"]),
        makeTitle("history-action", ["Action"]),
        makeTitle("candidate-drama", ["Drama"]),
    ];
    const interactions = [
        makeInteraction("requester", "history-drama"),
        makeInteraction("requester", "history-action"),
        makeInteraction("neighbor", "history-drama"),
        makeInteraction("neighbor", "candidate-drama"),
    ];

    const [recommendation] = recommendTitles({
        userId: "requester",
        titles,
        interactions,
    });

    assert.equal(recommendation.score, 1);
    assert.match(recommendation.explanation, /genres in your viewing history/);
    assert.doesNotMatch(recommendation.explanation, /similar interaction patterns/);
});

test("missing user history, empty candidates, and empty interaction history return no suggestions", () => {
    const titles = [makeTitle("candidate", ["Drama"])];

    assert.deepEqual(
        recommendTitles({
            userId: "requester",
            titles,
            interactions: [makeInteraction("another-user", "candidate")],
        }),
        []
    );
    assert.deepEqual(
        recommendTitles({
            userId: "requester",
            titles: [],
            interactions: [makeInteraction("requester", "candidate")],
        }),
        []
    );
    assert.deepEqual(
        recommendTitles({
            userId: "requester",
            titles,
            interactions: [],
        }),
        []
    );
});

test("interaction signals are capped at full watch and genres are case-insensitive", () => {
    const titles = [
        makeTitle("history", [" drama "]),
        makeTitle("candidate", ["DRAMA"]),
    ];

    const [recommendation] = recommendTitles({
        userId: "requester",
        titles,
        interactions: [
            makeInteraction("requester", "history", {
                watchedSeconds: 500,
            }),
        ],
    });

    assert.equal(recommendation.score, 1);
    assert.deepEqual(recommendation.genres, ["DRAMA"]);
});

test("ties use title ID ordering regardless of input order and output omits private metadata", () => {
    const titles = [
        makeTitle("z-candidate", ["Drama"]),
        makeTitle("history", ["Drama"]),
        makeTitle("a-candidate", ["Drama"]),
    ];
    const interactions = [makeInteraction("requester", "history")];
    const score = (inputTitles, inputInteractions, limit) =>
        recommendTitles({
            userId: "requester",
            titles: inputTitles,
            interactions: inputInteractions,
            ...(limit === undefined ? {} : { limit }),
        });

    const first = score(titles, interactions);
    const second = score([...titles].reverse(), [...interactions].reverse());

    assert.deepEqual(
        first.map(({ titleId, score: value }) => ({ titleId, score: value })),
        [
            { titleId: "a-candidate", score: 1 },
            { titleId: "z-candidate", score: 1 },
        ]
    );
    assert.deepEqual(second, first);
    assert.deepEqual(
        score(titles, interactions).slice(0, 1),
        score(titles, interactions, 1)
    );
    assert.deepEqual(Object.keys(first[0]), [
        "titleId",
        "name",
        "genres",
        "score",
        "explanation",
    ]);
    assert.doesNotMatch(JSON.stringify(first), /private-provider|private-key/);
});

test("limit is bounded and malformed inputs fail explicitly", () => {
    const titles = [makeTitle("history", ["Drama"]), makeTitle("candidate", ["Drama"])];
    const interactions = [makeInteraction("requester", "history")];

    assert.deepEqual(
        recommendTitles({ userId: "requester", titles, interactions, limit: 0 }),
        []
    );
    assert.throws(
        () => recommendTitles({ userId: "requester", titles, interactions, limit: 21 }),
        RangeError
    );
    assert.throws(
        () => recommendTitles({ userId: "", titles, interactions }),
        TypeError
    );
    assert.throws(
        () => recommendTitles({ userId: "requester", titles: {}, interactions }),
        TypeError
    );
});
