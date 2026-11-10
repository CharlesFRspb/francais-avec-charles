/**
 * Point d'entrée des Cloud Functions : le code vit dans lib/, par domaine.
 * Les noms exportés (et donc les URL) ne changent pas.
 */
Object.assign(exports,
  require("./lib/teacher"),
  require("./lib/admin"),
  require("./lib/llm"),
);
