# Connectly v1.0.0 — IPT Base Project

Connectly is a basic social media web application used as the common base project for Integrative Programming and Technologies (IPT).

The application is already functional at the start of the course. During IPT, you will continue working with Connectly as you apply system integration concepts and extend its capabilities.

## Current Features

Connectly currently supports:

- viewing a community feed
- creating posts
- editing and deleting your own posts
- liking and unliking posts
- viewing and adding comments
- checking new posts, edits and comments with OpenAI content moderation
- viewing user profiles
- editing the current user's profile
- searching for people and posts through Discover
- displaying locally stored images in posts

## Technologies

Connectly uses:

- HTML
- CSS
- JavaScript
- Node.js
- Express
- JSON files for lightweight data persistence

## Running Connectly

### 1. Install dependencies

Use Node.js 22 or newer. From the Connectly project folder, run:

```bash
npm install
```

### 2. Configure API keys

Create a file named `.env` beside `server.js`. Add an [OpenAI API key](https://platform.openai.com/api-keys) to enable posting, editing and commenting. Add a [Geoapify API key](https://myprojects.geoapify.com/) if you want city suggestions.

```dotenv
OPENAI_API_KEY=your_openai_key_here
GEOAPIFY_API_KEY=your_geoapify_key_here
```

Replace the placeholders with real keys or omit unused lines. Keep `.env` private and restart the server after changes.

### 3. Start the application

Run:

```bash
npm start
```

### 4. Open Connectly

In your browser, go to:

```text
http://localhost:3000
```

## Project Structure

```text
Connectly/
├── data/
│   ├── posts.json
│   └── users.json
├── public/
│   ├── images/
│   ├── index.html
│   ├── script.js
│   └── style.css
├── .gitignore
├── geoapify.js
├── geoapify.test.js
├── moderation.js
├── moderation.test.js
├── package.json
├── posts.integration.test.js
├── package-lock.json
├── README.md
└── server.js
```

## Starting Point

Connectly v1.0.0 is provided as a working application. You are not expected to rebuild the base application before beginning IPT work.

This copy will become your continuing IPT project. As the course progresses, you will extend and strengthen the same Connectly application as you apply the integration concepts and requirements introduced in IPT.

Keep your project working as you progress. The integrations and improvements you make during guided practice and independent tasks become part of the Connectly system you will continue developing in later weeks.

## Post images

Enter post text, choose one optional JPEG, PNG or WebP image (up to 5 MB and 40 megapixels), then check the preview before posting. Animated images are unsupported. When editing, keep the current image, choose a replacement or select Remove image. Failed submissions keep the draft open for retry.

The create and edit endpoints accept multipart form data with an `image` file. Multer holds the upload in memory. Sharp validates it, corrects orientation, flattens transparency onto white and converts it to JPEG with a maximum side of 2048 pixels. OpenAI checks the resulting image and caption together. Only approved uploads are stored in `data/uploads/` and served under `/uploads/`. Keep this directory with `data/posts.json` when backing up or deploying. Text-only edits retain the existing image unless `removeImage` is set to the string `"true"`.

## OpenAI content moderation

Before saving a new post, an edited post or a new comment, Express runs the middleware in `moderation.js`. It trims the text and sends it to OpenAI's `/v1/moderations` endpoint using `omni-moderation-latest`. Only text that receives a valid, unflagged result reaches the save handler.

Connectly checks all 13 categories in the [OpenAI moderation guide](https://developers.openai.com/api/docs/guides/moderation). Each category must have a boolean flag and a matching finite numeric score from 0 through 1. Additional categories must also have matching scores. Missing or malformed data stops publication with HTTP 502. An overall flag or any individual category flag blocks publication with HTTP 422. Connectly uses OpenAI's classifications without applying a separate score cutoff.

| HTTP status | Why the submission was not saved |
| --- | --- |
| 400 | Content is missing, blank or not a string. |
| 413 | The image exceeds 5 MB. |
| 422 | OpenAI flagged the submission. Revise the text or replace the image. |
| 502 | The request failed or the response was invalid. |
| 503 | The server has no OpenAI API key. |
| 504 | Moderation exceeded 20 seconds with an upload or five seconds for text alone. |

## Geoapify city search and validation

Posts and profiles use autocomplete while typing. On save, the server checks nonempty locations with [Geoapify forward geocoding](https://apidocs.geoapify.com/docs/geocoding/forward-geocoding/) at `/v1/geocode/search`. Connectly requires a city match with a confidence of at least 0.8 and rejects tied top matches for different cities. Include a region and country if a search is ambiguous.

The original location text is retained alongside `locationDetails` containing the formatted city, latitude, longitude and confidence. Expand a post's location to inspect them. Coordinates describe the city, not the user's device. Confidence describes the search match. If the service is unavailable, new manual locations are saved as unverified. Changing or clearing a location removes stale coordinates. Older records remain readable without migration.

Restart with `npm start`. In Edit Profile, type at least three characters in Location. Select a city and save the profile to keep it. Manual entry works without a key.

`server.js` routes `GET /api/locations?q=Manila` to `geoapify.js`. The handler accepts 3 to 100 characters after trimming, requests up to five cities from [Geoapify Autocomplete](https://apidocs.geoapify.com/docs/geocoding/address-autocomplete/) and returns unique, nonempty location names.

## Automated tests

Run the following command from the project root after installing dependencies.

```bash
npm test
```

`moderation.test.js` uses Node's test runner and simulates OpenAI responses. It checks the outgoing request, approved text and each rejection case above. Tests require no API key or running server, make no network requests and leave the JSON data files unchanged.

Run `node --test geoapify.test.js` for the location tests alone. They simulate Geoapify responses and check query validation, request parameters, duplicate and empty results, missing credentials, service errors and timeouts.

Run `node --test posts.integration.test.js` to check persistence. The tests start Express on a temporary localhost port and simulate moderation responses. They compare a temporary `posts.json` byte for byte before and after rejected posts, edits and comments. Approved requests confirm that each route can save changes to the same test file. The tests use no live API credentials or project data.
