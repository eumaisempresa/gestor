import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def hours(minutes):
    whole, remainder = divmod(minutes, 60)
    return f"{whole}h{remainder:02d}" if remainder else f"{whole}h"


class PublicCatalogTests(unittest.TestCase):
    def test_catalog_is_static_complete_and_precedes_access(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        manifest = json.loads((ROOT / "data" / "cursos.json").read_text(encoding="utf-8"))
        match = re.search(r'<section id="public-course-summary".*?</section>', html, re.S)
        self.assertIsNotNone(match, "catálogo precisa estar no HTML para indexação e previews")
        summary = match.group(0)
        self.assertLess(html.index(summary), html.index('id="euplus-sync-root"'))
        self.assertEqual(len(manifest), 10)
        self.assertEqual(sum(len(course["module_files"]) for course in manifest), 70)
        self.assertEqual(len(re.findall(r'<li(?:\s|>)', summary)), 10)
        for course in manifest:
            workload = course["workload"]
            low = hours(workload["min_minutes"])
            high = hours(workload["max_minutes"])
            label = f"≈{low}" if low == high else f"{low}–{high}"
            with self.subTest(course=course["course_id"]):
                self.assertIn(f'<strong class="public-course-title">{course["title"]}</strong>', summary)
                self.assertIn(course["summary"], summary)
                self.assertIn(label, summary)
        self.assertIn("Formação aberta, sem cobrança; certificado sem pagamento.", summary)
        self.assertIn("abre diretamente", summary)
        self.assertIn("sem código de e-mail", summary)
        self.assertIn("sem passe de 60 dias", summary)


if __name__ == "__main__":
    unittest.main()
