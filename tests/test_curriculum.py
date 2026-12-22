import json
import statistics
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
                self.assertGreater(assessment["estimated_minutes"], 0)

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
                    lengths = [len(option.strip()) for option in quiz["options"]]
                    median = statistics.median(lengths)
                    self.assertLessEqual(lengths[quiz["answer_index"]], median * 1.2, "A resposta correta não deve se destacar pelo tamanho")
                    duration = module.get("activity_minutes")
                    self.assertIsInstance(duration, dict)
                    self.assertGreater(duration.get("min", 0), 0)
                    self.assertGreaterEqual(duration.get("max", 0), duration["min"])

    def test_course_9_module_4_answer_index_remains_canonical_and_correct(self):
        course = self.courses[8]
        quiz = course["modules"][3]["quiz"]
        self.assertEqual(quiz["answer_index"], 0)
        self.assertIn("finalidade", quiz["options"][0].lower())
        self.assertIn("proporcionais ao risco", quiz["options"][0].lower())
        self.assertIn("proporcionalidade", quiz["explanation"].lower())

    def test_course_2_book_description_is_specific_to_priorities(self):
        course = self.courses[1]
        description = course.get("book_description", "")
        self.assertTrue(description)
        self.assertIn("prioridades", description.lower())
        self.assertIn("renúncias", description.lower())
        self.assertNotEqual(description, "Este caderno reúne suas respostas dos sete módulos e ajuda a transformar aprendizados em ações de gestão.")

    def test_workload_metadata_has_realistic_activity_based_calculation(self):
        manifest = json.loads((ROOT / "data" / "cursos.json").read_text(encoding="utf-8"))
        manifest_by_id = {course["course_id"]: course for course in manifest}
        for course in self.courses:
            compiled = manifest_by_id[course["course_id"]]["workload"]
            activity_min = sum(module["activity_minutes"]["min"] for module in course["modules"])
            activity_max = sum(module["activity_minutes"]["max"] for module in course["modules"])
            fixed = len(course["modules"]) * 5 + course["final_assessment"]["estimated_minutes"]
            with self.subTest(course=course["course_id"]):
                self.assertEqual(compiled["activity_min_minutes"], activity_min)
                self.assertEqual(compiled["activity_max_minutes"], activity_max)
                self.assertEqual(compiled["lesson_quiz_minutes"], 35)
                self.assertEqual(compiled["assessment_minutes"], course["final_assessment"]["estimated_minutes"])
                self.assertEqual(compiled["min_minutes"], activity_min + fixed)
                self.assertEqual(compiled["max_minutes"], activity_max + fixed)
                self.assertGreaterEqual(compiled["min_minutes"], 60)

    def test_sensitive_modules_have_official_clickable_sources(self):
        profile_course = self.courses[5]
        profile_module = profile_course["modules"][0]
        self.assertTrue(any("SATEPSI" in source["title"] for source in profile_module.get("official_sources", [])))
        governance = self.courses[8]
        for module in governance["modules"]:
            with self.subTest(module=module["number"]):
                self.assertTrue(module.get("official_sources"), "Módulos de governança e riscos devem ter referências oficiais")
        ai_module = governance["modules"][5]
        self.assertTrue(any("Inteligência Artificial" in source["title"] for source in ai_module["official_sources"]))
        all_sources = [source for course in self.courses for module in course["modules"] for source in module.get("official_sources", [])]
        self.assertGreaterEqual(len(all_sources), 40)
        for source in all_sources:
            with self.subTest(source=source.get("title")):
                self.assertTrue(source.get("institution", "").strip())
                self.assertTrue(source.get("title", "").strip())
                self.assertTrue(source.get("relevance", "").strip())
                self.assertTrue(source.get("url", "").startswith("https://"))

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

    def test_module_1_is_distinct_in_each_course(self):
        signatures = [
            (course["modules"][0]["title"], course["modules"][0]["outcome"], course["modules"][0]["book_prompt"])
            for course in self.courses
        ]
        self.assertEqual(len(set(signatures)), 10)

    def test_footer_has_ecosystem_author_and_all_published_tracks(self):
        index = (ROOT / "index.html").read_text(encoding="utf-8")
        self.assertIn('href="https://www.eumaisempresa.com.br"', index)
        self.assertIn('href="https://trilhas.eumaisempresa.com.br/empreender/"', index)
        self.assertIn('href="https://trilhas.eumaisempresa.com.br/negocio/"', index)
        self.assertIn('href="https://trilhas.eumaisempresa.com.br/gestor/"', index)
        self.assertIn('href="https://trilhas.eumaisempresa.com.br/vida/"', index)
        self.assertIn('href="https://trilhas.eumaisempresa.com.br/missao/"', index)
        self.assertIn("Responsável pela formação: Bruno Vieira", index)
        self.assertIn("CRA-ES 28692", index)
        self.assertIn("registro em 22/09/2020", index)
        self.assertNotIn("EU+ Empresa ·", index)
        self.assertNotIn("CRA: ______", index)
        self.assertIn("seu progresso ainda não está sendo salvo na sua conta. se fechar ou recarregar esta página, as respostas podem se perder.", index.lower())

    def test_site_keeps_local_storage_namespace_and_certificate_rules(self):
        app = (ROOT / "app.js").read_text(encoding="utf-8")
        index = (ROOT / "index.html").read_text(encoding="utf-8")
        progress = (ROOT / "progress.js").read_text(encoding="utf-8")
        styles = (ROOT / "styles.css").read_text(encoding="utf-8")
        self.assertIn("euplus.gestor.progress.v1", app)
        self.assertIn("localStorage", app)
        self.assertIn("leadership_profile_tool", app)
        self.assertIn("four_interpretations", app)
        self.assertIn("MIN_BOOK_CHARS = 80", progress)
        self.assertIn("MIN_ASSESSMENT_CHARS = 150", progress)
        self.assertIn("MIN_ASSESSMENT_JUSTIFICATION_CHARS = 80", progress)
        self.assertIn("window.print()", app)
        self.assertIn("button button-secondary hidden", app)
        self.assertIn("print.classList.remove('hidden')", app)
        self.assertIn("paper.classList.remove('hidden')", app)
        self.assertIn("Li e concordo com", app)
        self.assertIn("Emissão bloqueada", app)
        self.assertIn("Certificado de Formação do Gestor", app)
        self.assertIn("Bruno Vieira", app)
        self.assertIn("Administrador · CRA-ES 28692", app)
        self.assertIn("registro em 22/09/2020", app)
        self.assertIn("assets/bruno-vieira-signature.png", app)
        self.assertIn("Código de verificação: reservado para Apps Script", app)
        self.assertIn("Página de validação: reservada para Apps Script", app)
        self.assertIn("não uma credencial acadêmica oficial", app)
        self.assertIn('href="#volume"', index)
        self.assertIn(".certificate-paper .certificate-title", styles)
        self.assertIn(".quiz-options{min-inline-size:0;margin:", styles)
        self.assertNotIn("google.script.run", app)
        self.assertNotIn("euplus.negocio.progress.v1", app)
        self.assertNotIn("euplus.empreender", app)
        self.assertIn("seu progresso ainda não está sendo salvo na sua conta. se fechar ou recarregar esta página, as respostas podem se perder.", index.lower())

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
