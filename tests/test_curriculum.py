import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE_DIR = ROOT / "data" / "cursos-completos"


class CurriculumTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.courses = [json.loads(path.read_text(encoding="utf-8")) for path in sorted(SOURCE_DIR.glob("*.json"))]
        cls.courses.sort(key=lambda course: course["course_id"])

    def test_ten_courses_with_seven_modules_and_assessments(self):
        self.assertEqual(len(self.courses), 10)
        self.assertEqual([course["course_id"] for course in self.courses], [f"curso-{i:02d}" for i in range(1, 11)])
        for course in self.courses:
            with self.subTest(course=course["course_id"]):
                self.assertEqual(len(course["modules"]), 7)
                self.assertEqual([module["number"] for module in course["modules"]], list(range(1, 8)))
                assessment = course["final_assessment"]
                self.assertTrue(assessment["title"].strip())
                self.assertTrue(assessment["challenge"].strip())
                self.assertTrue(assessment["deliverable"].strip())
                self.assertEqual(len(assessment["rubric"]), 3)

    def test_each_module_has_book_activity_and_four_option_quiz(self):
        for course in self.courses:
            for module in course["modules"]:
                with self.subTest(course=course["course_id"], module=module["number"]):
                    for field in ("title", "outcome", "lesson", "activity", "book_prompt"):
                        self.assertTrue(module[field].strip())
                    quiz = module["quiz"]
                    self.assertEqual(len(quiz["options"]), 4)
                    self.assertEqual(len(set(quiz["options"])), 4)
                    self.assertIn(quiz["answer_index"], range(4))
                    self.assertTrue(quiz["explanation"].strip())

    def test_leadership_profile_is_reflective_not_psychometric(self):
        course = self.courses[5]
        tools = [module.get("leadership_profile_tool") for module in course["modules"] if module.get("leadership_profile_tool")]
        self.assertEqual(len(tools), 1)
        tool = tools[0]
        labels = tool["scale_labels"]
        self.assertEqual(len(labels), 4)
        self.assertEqual(len(tool["questions"]), 12)
        for question in tool["questions"]:
            self.assertEqual(len(question["options"]), 4)
            self.assertEqual({option["style"] for option in question["options"]}, set(labels))
        self.assertEqual({item["style"] for item in tool["four_interpretations"]}, set(labels))
        disclaimer = f"{tool['intro']} {tool['result_note']}".lower()
        self.assertIn("inspirado no disc", disclaimer)
        self.assertIn("não é teste psicométrico", disclaimer)
        self.assertIn("não", disclaimer)
        self.assertIn("seleção", disclaimer)

    def test_site_has_local_only_storage_unique_namespace_and_profile_ui(self):
        app = (ROOT / "app.js").read_text(encoding="utf-8")
        index = (ROOT / "index.html").read_text(encoding="utf-8")
        self.assertIn("euplus.gestor.progress.v1", app)
        self.assertIn("localStorage", app)
        self.assertIn("leadership_profile_tool", app)
        self.assertIn("four_interpretations", app)
        self.assertIn("window.print()", app)
        self.assertIn("href=\"#volume\"", index)
        self.assertNotIn("google.script.run", app)
        self.assertNotIn("euplus.negocio.progress.v1", app)
        self.assertNotIn("euplus.empreender", app)

    def test_compiled_manifest_and_70_module_files_exist(self):
        manifest = json.loads((ROOT / "data" / "cursos.json").read_text(encoding="utf-8"))
        self.assertEqual(len(manifest), 10)
        self.assertEqual(sum(len(course["module_files"]) for course in manifest), 70)
        for course in manifest:
            for module_file in course["module_files"]:
                self.assertTrue((ROOT / "data" / module_file).is_file(), module_file)
        profile_manifest = next(course for course in manifest if course["course_id"] == "curso-06")
        profile_module = json.loads((ROOT / "data" / profile_manifest["module_files"][0]).read_text(encoding="utf-8"))
        self.assertEqual(len(profile_module["leadership_profile_tool"]["questions"]), 12)


if __name__ == "__main__":
    unittest.main()
