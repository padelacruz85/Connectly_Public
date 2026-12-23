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

From the Connectly project folder, run:

```bash
npm install
```

### 2. Start the application

Run:

```bash
npm start
```

### 3. Open Connectly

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
├── package.json
├── package-lock.json
├── README.md
└── server.js
```

## Starting Point

Connectly v1.0.0 is provided as a working application. You are not expected to rebuild the base application before beginning IPT work.

This copy will become your continuing IPT project. As the course progresses, you will extend and strengthen the same Connectly application as you apply the integration concepts and requirements introduced in IPT.

Keep your project working as you progress. The integrations and improvements you make during guided practice and independent tasks become part of the Connectly system you will continue developing in later weeks.