const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "../..");
const FILE = process.env.PERGUNTAS || path.join(ROOT, "perguntas.txt");
const EXAMPLE = path.join(ROOT, "perguntas.exemplo.txt");

// Formato de cada linha: pergunta | resposta ; resposta alternativa
function parse(text) {
  const questions = [];
  const errors = [];
  text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .forEach((raw, i) => {
      const line = raw.trim();
      if (!line || line.startsWith("#")) return;
      const cut = line.indexOf("|");
      const question = (cut < 0 ? line : line.slice(0, cut)).trim();
      const answers = (cut < 0 ? "" : line.slice(cut + 1))
        .split(";")
        .map((a) => a.trim())
        .filter(Boolean);
      const words = question.replace(/[\s?]+$/, "").split(/\s+/).filter(Boolean);
      if (!words.length || !answers.length) {
        errors.push(`Linha ${i + 1}: use "pergunta | resposta"`);
        return;
      }
      questions.push({ words, answers });
    });
  return { questions, errors };
}

function load() {
  if (!fs.existsSync(FILE)) fs.copyFileSync(EXAMPLE, FILE);
  return parse(fs.readFileSync(FILE, "utf8"));
}

module.exports = { parse, load, FILE };
