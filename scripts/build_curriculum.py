#!/usr/bin/env python3
"""Compile complete course JSON sources into the portal manifest and module files."""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE_DIR = ROOT / "data" / "cursos-completos"
DATA_DIR = ROOT / "data"
MANIFEST_PATH = DATA_DIR / "cursos.json"


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, value) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def normalize_assessment(course: dict, source: Path) -> dict:
    assessment = course["final_assessment"]
    for field in ("title", "challenge", "deliverable"):
        if not isinstance(assessment.get(field), str) or not assessment[field].strip():
            raise ValueError(f"{source.name}: final_assessment.{field} ausente")
    estimated_minutes = assessment.get("estimated_minutes")
    if not isinstance(estimated_minutes, int) or estimated_minutes <= 0:
        raise ValueError(f"{source.name}: final_assessment.estimated_minutes inválido")
    rubric = assessment.get("rubric")
    if not isinstance(rubric, list) or len(rubric) != 3:
        raise ValueError(f"{source.name}: mini-prova precisa de exatamente três critérios")
    normalized = []
    for item in rubric:
        if isinstance(item, str) and item.strip():
            normalized.append(item.strip())
        elif isinstance(item, dict):
            criterion = item.get("criterion")
            description = item.get("description")
            if not isinstance(criterion, str) or not criterion.strip() or not isinstance(description, str) or not description.strip():
                raise ValueError(f"{source.name}: critério estruturado incompleto")
            normalized.append(f"{criterion.strip()}: {description.strip()}")
        else:
            raise ValueError(f"{source.name}: critério da rubrica vazio ou inválido")
    return {**assessment, "rubric": normalized}


def normalize_workload(course: dict, source: Path) -> dict:
    activity_min = 0
    activity_max = 0
    for module in course["modules"]:
        duration = module.get("activity_minutes") or {}
        low, high = duration.get("min"), duration.get("max")
        if not isinstance(low, int) or not isinstance(high, int) or low <= 0 or high < low:
            raise ValueError(f"{source.name}, módulo {module['number']}: activity_minutes inválido")
        activity_min += low
        activity_max += high
    lesson_quiz_minutes = len(course["modules"]) * 5
    assessment_minutes = course["final_assessment"]["estimated_minutes"]
    return {
        "activity_min_minutes": activity_min,
        "activity_max_minutes": activity_max,
        "lesson_quiz_minutes": lesson_quiz_minutes,
        "assessment_minutes": assessment_minutes,
        "min_minutes": activity_min + lesson_quiz_minutes + assessment_minutes,
        "max_minutes": activity_max + lesson_quiz_minutes + assessment_minutes,
    }


def validate_course(course: dict, source: Path) -> dict:
    required = ("course_id", "title", "summary", "objective", "modules", "final_assessment")
    missing = [key for key in required if not course.get(key)]
    if missing:
        raise ValueError(f"{source.name}: campos ausentes: {', '.join(missing)}")
    if len(course["modules"]) != 7:
        raise ValueError(f"{source.name}: esperado exatamente sete módulos")
    for expected_number, module in enumerate(course["modules"], start=1):
        if module.get("number") != expected_number:
            raise ValueError(f"{source.name}: módulo {expected_number} fora de ordem")
        for field in ("title", "outcome", "lesson", "activity", "book_prompt"):
            if not isinstance(module.get(field), str) or not module[field].strip():
                raise ValueError(f"{source.name}, módulo {expected_number}: {field} vazio/ausente")
        quiz = module.get("quiz") or {}
        if not isinstance(quiz.get("question"), str) or not quiz["question"].strip():
            raise ValueError(f"{source.name}, módulo {expected_number}: pergunta do quiz ausente")
        options = quiz.get("options")
        if not isinstance(options, list) or len(options) != 4 or len(set(options)) != 4:
            raise ValueError(f"{source.name}, módulo {expected_number}: quiz precisa ter quatro alternativas distintas")
        if not isinstance(quiz.get("answer_index"), int) or quiz["answer_index"] not in range(4):
            raise ValueError(f"{source.name}, módulo {expected_number}: answer_index inválido")
        if not isinstance(quiz.get("explanation"), str) or not quiz["explanation"].strip():
            raise ValueError(f"{source.name}, módulo {expected_number}: explicação do quiz ausente")
        profile = module.get("leadership_profile_tool")
        if profile:
            labels = profile.get("scale_labels")
            questions = profile.get("questions")
            interpretations = profile.get("four_interpretations")
            if not isinstance(labels, list) or len(labels) != 4 or len(set(labels)) != 4:
                raise ValueError(f"{source.name}, módulo {expected_number}: perfil deve ter quatro tendências distintas")
            if not isinstance(questions, list) or len(questions) != 12:
                raise ValueError(f"{source.name}, módulo {expected_number}: perfil educativo precisa de 12 perguntas")
            for question_number, question in enumerate(questions, start=1):
                options = question.get("options") or []
                if not question.get("prompt", "").strip() or len(options) != 4:
                    raise ValueError(f"{source.name}, módulo {expected_number}: pergunta {question_number} do perfil incompleta")
                if any(not option.get("text", "").strip() or option.get("style") not in labels for option in options):
                    raise ValueError(f"{source.name}, módulo {expected_number}: opções do perfil devem mapear às quatro tendências")
                if {option["style"] for option in options} != set(labels):
                    raise ValueError(f"{source.name}, módulo {expected_number}: cada pergunta deve oferecer uma opção por tendência")
            if not isinstance(interpretations, list) or len(interpretations) != 4:
                raise ValueError(f"{source.name}, módulo {expected_number}: perfil deve explicar as quatro tendências")
            if {item.get("style") for item in interpretations} != set(labels):
                raise ValueError(f"{source.name}, módulo {expected_number}: interpretação precisa corresponder às quatro tendências")
            for item in interpretations:
                if any(not isinstance(item.get(field), str) or not item[field].strip() for field in ("strengths", "watch_out", "growth_question")):
                    raise ValueError(f"{source.name}, módulo {expected_number}: interpretação de perfil incompleta")
            disclaimer = " ".join([profile.get("intro", ""), profile.get("result_note", "")]).lower()
            if "não" not in disclaimer or "psicométrico" not in disclaimer or "disc" not in disclaimer:
                raise ValueError(f"{source.name}, módulo {expected_number}: perfil deve declarar seus limites educativos e não psicométricos")
    return normalize_assessment(course, source)


def main() -> None:
    sources = sorted(SOURCE_DIR.glob("*.json"))
    if len(sources) != 10:
        raise ValueError(f"Esperados 10 cursos completos em {SOURCE_DIR}; encontrados {len(sources)}")
    loaded = [(read_json(path), path) for path in sources]
    loaded.sort(key=lambda pair: int(pair[0]["course_id"].split("-")[-1]))
    seen_ids: set[str] = set()
    manifest = []
    for course, source in loaded:
        final_assessment = validate_course(course, source)
        workload = normalize_workload(course, source)
        course_id = course["course_id"]
        if course_id in seen_ids:
            raise ValueError(f"ID de curso repetido: {course_id}")
        seen_ids.add(course_id)
        module_files = []
        for module in course["modules"]:
            file_name = f"cursos/{course_id}/modulo-{module['number']:02d}.json"
            payload = {**module, "course_id": course_id, "course_title": course["title"]}
            write_json(DATA_DIR / file_name, payload)
            module_files.append(file_name)
        manifest.append({
            "course_id": course_id,
            "slug": course.get("slug", course_id),
            "title": course["title"],
            "summary": course["summary"],
            "objective": course["objective"],
            "book_description": course.get("book_description", ""),
            "workload": workload,
            "final_assessment": final_assessment,
            "module_files": module_files,
        })
    expected = {f"curso-{number:02d}" for number in range(1, 11)}
    if seen_ids != expected:
        raise ValueError("Os IDs devem ser curso-01 até curso-10")
    write_json(MANIFEST_PATH, manifest)
    print(f"Manifesto: {MANIFEST_PATH}")
    print(f"Cursos compilados: {len(manifest)}; módulos: {sum(len(course['module_files']) for course in manifest)}")


if __name__ == "__main__":
    main()
