const mongoose = require("mongoose");

const isValidGenres = (genres) => {
    if (!Array.isArray(genres)) return false;

    const normalizedGenres = genres.map((genre) =>
        typeof genre === "string" ? genre.trim().toLowerCase() : ""
    );
    return (
        normalizedGenres.every(Boolean) &&
        new Set(normalizedGenres).size === normalizedGenres.length
    );
};

const isOpaqueAssetKey = (assetKey) =>
    typeof assetKey === "string" &&
    assetKey.trim().length > 0 &&
    !/^[a-z][a-z\d+.-]*:\/\//i.test(assetKey.trim()) &&
    !/[?#]/.test(assetKey);

const videoAssetSchema = new mongoose.Schema(
    {
        provider: {
            type: String,
            required: true,
            trim: true,
            maxlength: 100,
        },
        assetKey: {
            type: String,
            required: true,
            trim: true,
            maxlength: 512,
            validate: {
                validator: isOpaqueAssetKey,
                message: "Asset key must not contain a URL, query, or fragment.",
            },
        },
        contentType: {
            type: String,
            trim: true,
            validate: {
                validator: (contentType) =>
                    contentType === undefined ||
                    /^video\/[a-z0-9!#$&^_.+-]+$/i.test(contentType),
                message: "Content type must be a valid video MIME type.",
            },
        },
    },
    { _id: false }
);

const titleSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
            maxlength: 200,
        },
        isPublished: {
            type: Boolean,
            default: false,
        },
        genres: {
            type: [
                {
                    type: String,
                    trim: true,
                    maxlength: 50,
                },
            ],
            default: [],
            validate: {
                validator: isValidGenres,
                message: "Genres must be non-empty and unique ignoring case.",
            },
        },
        durationSeconds: {
            type: Number,
            required: true,
            validate: {
                validator: (durationSeconds) =>
                    Number.isFinite(durationSeconds) && durationSeconds > 0,
                message: "Duration must be a finite positive number of seconds.",
            },
        },
        videoAsset: {
            type: videoAssetSchema,
            default: undefined,
        },
    },
    { timestamps: true }
);

titleSchema.index({ genres: 1 });

const Title = mongoose.model("Title", titleSchema);

module.exports = Title;
