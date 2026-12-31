
const express = require("express");
const path = require("path");
const dotenv = require("dotenv");

const app = express();
const PORT = process.env.PORT || 3000;

const PROJECT_ROOT = path.join(__dirname, "..");

dotenv.config({
  path: path.join(PROJECT_ROOT, ".env")
});

app.use(express.json());

// Главная страница FRAME
app.get("/", (req, res) => {
  res.sendFile(path.join(PROJECT_ROOT, "index.html"));
});

// CSS
app.get("/style.css", (req, res) => {
  res.sendFile(path.join(PROJECT_ROOT, "style.css"));
});

// JavaScript
app.get("/app.js", (req, res) => {
  res.sendFile(path.join(PROJECT_ROOT, "app.js"));
});

// Проверка сервера
app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    message: "FRAME server is running"
  });
});

// Запросы к TMDB
async function tmdbRequest(endpoint, params = {}) {
  const token = process.env.TMDB_READ_ACCESS_TOKEN;

  if (!token) {
    throw new Error("TMDB token is not configured");
  }

  const url = new URL(
    `https://api.themoviedb.org/3/${endpoint}`
  );

  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  });

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      accept: "application/json"
    }
  });

  if (!response.ok) {
    throw new Error(`TMDB error: ${response.status}`);
  }

  return response.json();
}

// Перемешивание массива
function shuffle(array) {
  const result = [...array];

  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }

  return result;
}

// Проверка числового параметра
function validNumber(value, min, max) {
  if (value === undefined || value === "") {
    return null;
  }

  const number = Number(value);

  if (!Number.isFinite(number)) {
    return null;
  }

  return Math.min(max, Math.max(min, number));
}

// Настройки настроения
const moodSettings = {
  cheerful: {
    genres: "35|16|10751",
    sort: "popularity.desc"
  },
  exciting: {
    genres: "28|12|53",
    sort: "popularity.desc"
  },
  thoughtful: {
    genres: "18|9648",
    sort: "vote_average.desc"
  },
  romantic: {
    genres: "10749|35",
    sort: "popularity.desc"
  },
  mysterious: {
    genres: "9648|53|27",
    sort: "vote_average.desc"
  },
  relaxing: {
    genres: "16|35|10751",
    sort: "vote_average.desc"
  }
};

// Возрастные ограничения TMDB для России
const ageRatings = {
  "0+": "0+",
  "6+": "6+",
  "12+": "12+",
  "16+": "16+",
  "18+": "18+"
};

// Каталог фильмов с фильтрами
app.get("/api/movies", async (req, res) => {
  try {
    const page = Math.min(
      500,
      Math.max(1, Number(req.query.page) || 1)
    );

    const params = {
      language: "ru-RU",
      region: "RU",
      sort_by: "popularity.desc",
      include_adult: "false",
      page
    };

    // Жанр
    const genre = String(req.query.genre || "").trim();

    if (/^\d+$/.test(genre)) {
      params.with_genres = genre;
    }

    // Год выпуска
    const year = validNumber(
      req.query.year,
      1870,
      new Date().getFullYear() + 2
    );

    if (year !== null) {
      params.primary_release_year = Math.floor(year);
    }

    // Минимальный рейтинг
    const minRating = validNumber(
      req.query.minRating,
      0,
      10
    );

    if (minRating !== null) {
      params["vote_average.gte"] = minRating;
      params["vote_count.gte"] = 20;
    }

    // Минимальная продолжительность
    const minRuntime = validNumber(
      req.query.minRuntime,
      1,
      500
    );

    if (minRuntime !== null) {
      params["with_runtime.gte"] = Math.floor(minRuntime);
    }

    // Максимальная продолжительность
    const maxRuntime = validNumber(
      req.query.maxRuntime,
      1,
      500
    );

    if (maxRuntime !== null) {
      params["with_runtime.lte"] = Math.floor(maxRuntime);
    }

    // Настроение
    const mood = String(req.query.mood || "").trim();
    const moodSetting = moodSettings[mood];

    if (moodSetting) {
      if (!params.with_genres) {
        params.with_genres = moodSetting.genres;
      }

      params.sort_by = moodSetting.sort;
    }

    // Возрастной рейтинг
    const ageRating = String(
      req.query.ageRating || ""
    ).trim();

    if (ageRatings[ageRating]) {
      params.certification_country = "RU";
      params["certification.lte"] = ageRatings[ageRating];
    }

    const movies = await tmdbRequest(
      "discover/movie",
      params
    );

    res.json(movies);

  } catch (error) {
    console.error("MOVIES ERROR:", error.message);

    res.status(500).json({
      error: "Не удалось загрузить фильмы",
      details: error.message
    });
  }
});

// Поиск фильмов
app.get("/api/search", async (req, res) => {
  try {
    const query = String(req.query.q || "").trim();

    if (!query) {
      return res.status(400).json({
        error: "Введите название фильма"
      });
    }

    const movies = await tmdbRequest("search/movie", {
      query,
      language: "ru-RU",
      region: "RU",
      include_adult: "false",
      page: 1
    });

    res.json(movies);

  } catch (error) {
    console.error("Search error:", error.message);

    res.status(500).json({
      error: "Ошибка поиска фильмов",
      details: error.message
    });
  }
});

// Случайная подборка фильмов без повторов
app.get("/api/random-movies", async (req, res) => {
  try {
    const count = Math.min(
      10,
      Math.max(1, Number(req.query.count) || 3)
    );

    const excludedIds = new Set(
      String(req.query.exclude || "")
        .split(",")
        .filter(Boolean)
    );

    const sortOptions = [
      "popularity.desc",
      "primary_release_date.desc",
      "vote_average.desc"
    ];

    const selectedMovies = new Map();
    const usedPages = new Set();
    const maxAttempts = 15;

    for (
      let attempt = 0;
      attempt < maxAttempts && selectedMovies.size < count;
      attempt++
    ) {
      let page;

      do {
        page = Math.floor(Math.random() * 500) + 1;
      } while (usedPages.has(page) && usedPages.size < 500);

      usedPages.add(page);

      const sortBy =
        sortOptions[
          Math.floor(Math.random() * sortOptions.length)
        ];

      const params = {
        language: "ru-RU",
        region: "RU",
        sort_by: sortBy,
        include_adult: "false",
        page
      };

      if (sortBy === "vote_average.desc") {
        params["vote_count.gte"] = 100;
      }

      const data = await tmdbRequest(
        "discover/movie",
        params
      );

      const shuffledMovies = shuffle(data.results || []);

      for (const movie of shuffledMovies) {
        const id = String(movie.id);

        if (excludedIds.has(id)) continue;
        if (selectedMovies.has(id)) continue;
        if (!movie.title) continue;

        selectedMovies.set(id, movie);

        if (selectedMovies.size >= count) break;
      }
    }

    res.json({
      results: Array.from(selectedMovies.values()),
      requested: count,
      returned: selectedMovies.size,
      pagesChecked: usedPages.size,
      totalResults: "TMDB catalog"
    });

  } catch (error) {
    console.error("Random movies error:", error.message);

    res.status(500).json({
      error: "Не удалось подобрать случайные фильмы",
      details: error.message
    });
  }
});

// Запуск сервера
app.listen(PORT, "0.0.0.0", () => {
  console.log(`FRAME server is running on port ${PORT}`);
});
