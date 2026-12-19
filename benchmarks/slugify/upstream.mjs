// Adapted from simov/slugify v1.6.6, test/slugify.js, lines 15–18, 132–153 and 280–287.
// Copyright (c) Simeon Velichkov. See LICENSE in this directory.
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const charMap = {
  'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'yo', 'ж': 'zh',
  'з': 'z', 'и': 'i', 'й': 'j', 'к': 'k', 'л': 'l', 'м': 'm', 'н': 'n', 'о': 'o',
  'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u', 'ф': 'f', 'х': 'h', 'ц': 'c',
  'ч': 'ch', 'ш': 'sh', 'щ': 'sh', 'ъ': 'u', 'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'yu',
  'я': 'ya',
  'А': 'A', 'Б': 'B', 'В': 'V', 'Г': 'G', 'Д': 'D', 'Е': 'E', 'Ё': 'Yo', 'Ж': 'Zh',
  'З': 'Z', 'И': 'I', 'Й': 'J', 'К': 'K', 'Л': 'L', 'М': 'M', 'Н': 'N', 'О': 'O',
  'П': 'P', 'Р': 'R', 'С': 'S', 'Т': 'T', 'У': 'U', 'Ф': 'F', 'Х': 'H', 'Ц': 'C',
  'Ч': 'Ch', 'Ш': 'Sh', 'Щ': 'Sh', 'Ъ': 'U', 'Ы': 'Y', 'Ь': '', 'Э': 'E', 'Ю': 'Yu',
  'Я': 'Ya', 'Є': 'Ye', 'І': 'I', 'Ї': 'Yi', 'Ґ': 'G', 'є': 'ye', 'і': 'i',
  'ї': 'yi', 'ґ': 'g'
};

export function run({ clearCache }) {
  let slugify = require("slugify");
  const cases = {
    emptyMap() {
      slugify.extend({ "ъ": "" });
      assert.equal(slugify("ъяъ"), "ya");
      // Exercise a custom filter without removing any of the characters in this input.
      assert.equal(slugify("ъяъ", { remove: /\d/g }), "ya");
      // The only difference between the two suites is this cache eviction.
      if (clearCache) delete require.cache[require.resolve("slugify")];
      slugify = require("slugify");
    },
    cyrillic() {
      for (const [character, replacement] of Object.entries(charMap)) {
        const expected = replacement ? "foo-" + replacement + "-bar-baz" : "foo-bar-baz";
        assert.equal(slugify("foo " + character + " bar baz"), expected);
      }
    },
    whitespace() {
      assert.equal(slugify("foo bar baz"), "foo-bar-baz");
      assert.equal(slugify("foo bar baz", "_"), "foo_bar_baz");
    }
  };

  for (const name of process.argv.slice(2)) {
    if (!Object.hasOwn(cases, name)) throw new Error("Unrecognized benchmark case");
    try {
      cases[name]();
      console.log(JSON.stringify({ name, passed: true }));
    } catch (error) {
      if (!(error instanceof assert.AssertionError)) throw error;
      console.log(JSON.stringify({ name, passed: false, expected: error.expected, actual: error.actual }));
    }
  }
}
