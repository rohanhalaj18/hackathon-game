const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const axios = require("axios");
require("dotenv").config();

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static("public"));

// =============================
// MONGODB CONNECTION
// =============================
mongoose.connect(
  process.env.MONGODB_URI || "mongodb://localhost:27017/learning_quest",
  {
    useNewUrlParser: true,
    useUnifiedTopology: true,
  }
);

// =============================
// USER SCHEMA
// =============================
const userSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  level: { type: Number, default: 1 },
  xp: { type: Number, default: 0 },
  totalPoints: { type: Number, default: 0 },
  streak: { type: Number, default: 0 },
  badges: [String],
  lastActive: { type: Date, default: Date.now },
  createdAt: { type: Date, default: Date.now },
});

const User = mongoose.model("User", userSchema);

// =============================
// TOPIC SCHEMA
// =============================
const topicSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  name: String,
  addedAt: { type: Date, default: Date.now },
});

const Topic = mongoose.model("Topic", topicSchema);

// =============================
// CHALLENGE HISTORY SCHEMA
// =============================
const challengeSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  topic: String,
  question: String,
  correct: Boolean,
  points: Number,
  xpGained: Number,
  completedAt: { type: Date, default: Date.now },
});

const Challenge = mongoose.model("Challenge", challengeSchema);

// =============================
// GROK AI — NEW IMPROVED GENERATOR
// =============================
async function generateChallengeWithGrok(topic, difficulty) {
  try {
    const seed = Math.random().toString(36).substring(2, 10);

    const response = await axios.post(
      "https://api.groq.com/openai/v1/chat/completions",
      {
        model: "llama-3.3-70b-versatile",
        messages: [
          {
            role: "system",
            content:
              "You generate educational multiple-choice quiz questions. Every output must be VALID JSON only. Each question must be unique — vary tone, phrasing, complexity, and avoid repetitive templates.",
          },
          {
            role: "user",
            content: `
Generate one unique MCQ for the topic "${topic}" at difficulty level ${difficulty}.
Random variation token: ${seed}

Return ONLY JSON in this format:
{
  "question": "text",
  "options": ["A","B","C","D"],
  "correct": 0,
  "explanation": "text"
}

Rules:
• DO NOT repeat question patterns.
• Options must be clearly different.
• Explanation must be short and helpful.
• JSON only. No markdown. No text outside JSON.
            `,
          },
        ],
        temperature: 1.15,
        max_tokens: 400,
      },
      {
        headers: {
          Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
          "Content-Type": "application/json",
        },
      }
    );

    const content = response.data.choices[0].message.content;
    const jsonMatch = content.match(/\{[\s\S]*\}/);

    if (jsonMatch) return JSON.parse(jsonMatch[0]);

    throw new Error("Invalid JSON returned by AI");
  } catch (error) {
    console.error("Grok AI Error:", error.message);

    return {
      question: `Which concept is fundamental in ${topic}?`,
      options: ["Concept A", "Concept B", "Concept C", "Concept D"],
      correct: 0,
      explanation: "Fallback question because AI failed.",
    };
  }
}

// =============================
// API ROUTES
// =============================

// Create / Get User
app.post("/api/user", async (req, res) => {
  try {
    const { name, email } = req.body;
    let user = await User.findOne({ email });

    if (!user) {
      user = new User({ name, email });
      await user.save();
    }

    res.json(user);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// User Profile
app.get("/api/user/:userId", async (req, res) => {
  try {
    const user = await User.findById(req.params.userId);
    res.json(user);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get Topics
app.get("/api/topics/:userId", async (req, res) => {
  try {
    const topics = await Topic.find({ userId: req.params.userId }).sort({
      addedAt: -1,
    });
    res.json(topics);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Add Topic
app.post("/api/topics", async (req, res) => {
  try {
    const { userId, name } = req.body;
    const topic = new Topic({ userId, name });
    await topic.save();
    res.json(topic);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Generate Challenge (AI)
app.post("/api/challenge/generate", async (req, res) => {
  try {
    const { topic, userLevel } = req.body;

    const difficulty = Math.min(5, Math.floor(userLevel / 2) + 1);

    const challengeData = await generateChallengeWithGrok(topic, difficulty);

    const challenge = {
      ...challengeData,
      topic,
      difficulty,
      points: difficulty * 20,
      xpReward: difficulty * 15,
    };

    res.json(challenge);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Submit challenge result
app.post("/api/challenge/submit", async (req, res) => {
  try {
    const { userId, topic, question, correct, points, xpGained } = req.body;

    const challenge = new Challenge({
      userId,
      topic,
      question,
      correct,
      points: correct ? points : 0,
      xpGained: correct ? xpGained : 0,
    });
    await challenge.save();

    if (correct) {
      const user = await User.findById(userId);

      user.xp += xpGained;
      user.totalPoints += points;
      user.streak += 1;

      const xpToNext = user.level * 100;

      if (user.xp >= xpToNext) {
        user.level += 1;
        user.xp -= xpToNext;
      }

      user.lastActive = new Date();
      await user.save();

      res.json({ success: true, user });
    } else {
      res.json({ success: false });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Award Badge
app.post("/api/badge/award", async (req, res) => {
  try {
    const { userId, badgeId } = req.body;
    const user = await User.findById(userId);

    if (!user.badges.includes(badgeId)) {
      user.badges.push(badgeId);
      await user.save();
      res.json({ awarded: true, user });
    } else {
      res.json({ awarded: false });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Challenge History
app.get("/api/history/:userId", async (req, res) => {
  try {
    const history = await Challenge.find({ userId: req.params.userId })
      .sort({ completedAt: -1 })
      .limit(20);

    res.json(history);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Leaderboard
app.get("/api/leaderboard", async (req, res) => {
  try {
    const leaderboard = await User.find()
      .sort({ totalPoints: -1 })
      .limit(10)
      .select("name level totalPoints badges");

    res.json(leaderboard);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// =============================
// START SERVER
// =============================
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🔥 Backend live on port ${PORT}`);
});
