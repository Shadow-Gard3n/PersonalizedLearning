import os
import re
import json
import io
import base64
import httpx
from bson import ObjectId
from google import genai
from google.genai import types
from dotenv import load_dotenv
from PIL import Image

load_dotenv()

# --- Configurations ---

# Gemini requires v1beta for JSON schema generation
gemini_client = genai.Client(http_options={'api_version': 'v1beta'})
GEMINI_MODEL = 'gemini-3.8-flash'

# Local Model Setup (Ollama default port)
USE_LOCAL_MODEL = os.getenv("USE_LOCAL_MODEL", "false").lower() == "true"
LOCAL_TEXT_MODEL = os.getenv("LOCAL_TEXT_MODEL", "llama3")
LOCAL_VISION_MODEL = os.getenv("LOCAL_VISION_MODEL", "llava")
OLLAMA_URL = "http://localhost:11434/api/generate"

MATH_FORMATTING_RULE = """
Formatting rule for math and formal notation:
- Always wrap inline math expressions in single dollar signs, e.g., $\\Sigma$, $\\delta$, $\\varepsilon$, $q_0$, $\\mathcal{P}(Q)$.
- Always wrap display equations or transition tables/derivations in double dollar signs, e.g., $$\\delta: Q \\times \\Sigma \\rightarrow Q$$.
- Never write bare LaTeX commands outside dollar signs.
"""

# Matches a single backslash NOT preceded by another backslash
_SINGLE_BACKSLASH_RE = re.compile(r'(?<!\\)\\(?![\\"/bfnrtu])')


def _to_json_safe(obj):
    """Recursively converts MongoDB ObjectId and nested structures into JSON-safe objects."""
    if isinstance(obj, ObjectId):
        return str(obj)
    if isinstance(obj, dict):
        return {k: _to_json_safe(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_to_json_safe(item) for item in obj]
    return obj


def _parse_json_response(raw_text: str):
    """Safely parses JSON responses, repairing unescaped LaTeX backslashes if needed."""
    text = (raw_text or "").strip()

    # Strip ```json ... ``` or ``` ... ``` wrappers if present
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text).strip()

    try:
        return json.loads(text)
    except json.JSONDecodeError:
        # Escape backslashes that aren't valid JSON escape sequences (e.g. \Sigma, \delta, \varepsilon)
        repaired = _SINGLE_BACKSLASH_RE.sub(r"\\\\", text)
        try:
            return json.loads(repaired)
        except json.JSONDecodeError:
            # Last-resort repair: double all backslashes
            doubled = text.replace("\\", "\\\\")
            return json.loads(doubled)


async def _call_local_model(prompt: str, model: str, format_json: bool = False, image_bytes: bytes = None) -> str:
    """Helper to route requests to a local Ollama instance."""
    payload = {
        "model": model,
        "prompt": prompt,
        "stream": False
    }

    if format_json:
        payload["format"] = "json"

    if image_bytes:
        payload["images"] = [base64.b64encode(image_bytes).decode('utf-8')]

    async with httpx.AsyncClient() as client:
        response = await client.post(OLLAMA_URL, json=payload, timeout=300.0)
        response.raise_for_status()
        return response.json()["response"]


def _normalize_evaluation(data: dict) -> dict:
    """Ensures required evaluation keys exist cleanly."""
    return {
        "score": float(data.get("score", 0.0)),
        "feedback": str(data.get("feedback", "")),
        "weak_topics": list(data.get("weak_topics") or []),
        "strong_topics": list(data.get("strong_topics") or []),
        "is_correct": bool(data.get("is_correct", False)),
    }


# --- Agents ---

async def planner_agent(topic: str, user_profile: list) -> dict:
    """Agent 1: Generates the overview and breaks the topic into sequential sub-topics."""
    safe_profile = _to_json_safe(user_profile)
    prompt = f"""
    You are an expert curriculum planner.
    Topic: {topic}
    Student's historical performance (weak & strong concepts): {json.dumps(safe_profile, default=str)}

    Create a study plan. Break the topic into 3 to 5 logical sub-topics.
    Prioritize or reinforce weak concepts where relevant, and build smoothly on strong concepts.
    {MATH_FORMATTING_RULE}

    Return ONLY a JSON object with this exact structure:
    {{
        "overview": "A brief summary of the whole session",
        "subtopics": [
            {{"title": "Subtopic 1", "description": "What this covers", "status": "pending"}},
            {{"title": "Subtopic 2", "description": "What this covers", "status": "pending"}}
        ]
    }}
    """

    if USE_LOCAL_MODEL:
        response_text = await _call_local_model(prompt, LOCAL_TEXT_MODEL, format_json=True)
        return _parse_json_response(response_text)

    response = await gemini_client.aio.models.generate_content(
        model=GEMINI_MODEL,
        contents=prompt,
        config=types.GenerateContentConfig(response_mime_type="application/json")
    )
    return _parse_json_response(response.text)


async def content_creator_agent(subtopic_title: str, subtopic_desc: str, overview: str) -> str:
    """Agent 2: Generates material for ONE specific subtopic."""
    prompt = f"""
    You are an expert educator. We are currently studying: {overview}
    Generate detailed, engaging study material ONLY for this specific subtopic:
    Title: {subtopic_title}
    Description: {subtopic_desc}

    Format using markdown with clear headings, bullet points, and step-by-step worked examples.
    Do not cover future subtopics.
    {MATH_FORMATTING_RULE}
    """

    if USE_LOCAL_MODEL:
        return await _call_local_model(prompt, LOCAL_TEXT_MODEL)

    response = await gemini_client.aio.models.generate_content(
        model=GEMINI_MODEL,
        contents=prompt
    )
    return response.text


async def interactive_tutor_agent(doubt: str, material: str, history: list) -> str:
    """Agent 3: Answers user doubts strictly based on the current material."""
    system_instruction = (
        f"You are a helpful tutor. The student is reading this material: {material}. "
        "Answer their doubts clearly, step by step, and concisely. "
        "If they ask about something completely off-topic, gently guide them back.\n"
        f"{MATH_FORMATTING_RULE}"
    )

    if USE_LOCAL_MODEL:
        history_text = "\n".join([f"{msg['role'].capitalize()}: {msg['content']}" for msg in history])
        prompt = f"{system_instruction}\n\nChat History:\n{history_text}\n\nStudent Doubt: {doubt}\n\nTutor:"
        return await _call_local_model(prompt, LOCAL_TEXT_MODEL)

    formatted_history = [{"role": msg["role"], "parts": [{"text": msg["content"]}]} for msg in history]

    chat = gemini_client.aio.chats.create(
        model=GEMINI_MODEL,
        config=types.GenerateContentConfig(system_instruction=system_instruction),
        history=formatted_history
    )

    response = await chat.send_message(doubt)
    return response.text


async def assessment_generator_agent(material: str, concept: str) -> list:
    """Agent 4: Generates full problem-solving questions requiring step-by-step working."""
    prompt = f"""
    Based on the following learning material, generate 3 analytical, problem-solving questions
    that require the student to write out a full step-by-step solving method, derivation, trace,
    or formal construction in their notebook.
    Do NOT generate multiple-choice questions or A/B/C/D options.

    Main concept: {concept}

    Material:
    {material}

    {MATH_FORMATTING_RULE}

    You MUST output strictly in JSON format as an array of objects.
    Each object must have these keys:
    - "concept" (string): specific sub-concept tested
    - "prompt" (string): clear problem statement asking for full step-by-step working/solution
    - "expected_steps" (array of strings): key logical steps expected in a complete solution
    - "solution_guide" (string): concise reference solution/method for grading
    - "difficulty" (string: "easy", "medium", or "hard")
    """

    if USE_LOCAL_MODEL:
        response_text = await _call_local_model(prompt, LOCAL_TEXT_MODEL, format_json=True)
        return _parse_json_response(response_text)

    response = await gemini_client.aio.models.generate_content(
        model=GEMINI_MODEL,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema={
                "type": "ARRAY",
                "items": {
                    "type": "OBJECT",
                    "properties": {
                        "concept": {"type": "STRING"},
                        "prompt": {"type": "STRING"},
                        "expected_steps": {
                            "type": "ARRAY",
                            "items": {"type": "STRING"}
                        },
                        "solution_guide": {"type": "STRING"},
                        "difficulty": {"type": "STRING", "enum": ["easy", "medium", "hard"]}
                    },
                    "required": ["concept", "prompt", "expected_steps", "solution_guide", "difficulty"]
                }
            }
        )
    )
    return _parse_json_response(response.text)


async def vision_evaluator_agent(image_bytes: bytes, session_questions: list) -> dict:
    """Agent 5: Evaluates handwritten step-by-step solutions and identifies weak & strong concepts."""
    safe_questions = _to_json_safe(session_questions)
    prompt = f"""
    You are an AI grader evaluating handwritten notebook solutions.
    The student solved full problem-solving questions on paper and uploaded a photo of their working steps.
    Here are the questions, expected steps, and reference solution guides:
    {json.dumps(safe_questions, indent=2, default=str)}

    Carefully read the handwritten text, equations, state traces, or diagrams in the image.
    Evaluate their solving method step by step:
    - Identify "weak_topics": specific concepts or steps where they made errors, skipped key logic, or showed weak understanding.
    - Identify "strong_topics": specific concepts or steps they solved accurately and understood well.

    {MATH_FORMATTING_RULE}

    Return your evaluation strictly in the following JSON format:
    Required keys:
    - "score" (number from 0 to 100)
    - "feedback" (string): step-by-step feedback on their solving method, strengths, and areas to fix
    - "weak_topics" (array of strings): concepts/steps needing improvement
    - "strong_topics" (array of strings): concepts/steps demonstrated well
    - "is_correct" (boolean): true if overall solution method and results are sound
    """

    if USE_LOCAL_MODEL:
        response_text = await _call_local_model(prompt, LOCAL_VISION_MODEL, format_json=True, image_bytes=image_bytes)
        return _normalize_evaluation(_parse_json_response(response_text))

    img = Image.open(io.BytesIO(image_bytes))
    response = await gemini_client.aio.models.generate_content(
        model=GEMINI_MODEL,
        contents=[prompt, img],
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema={
                "type": "OBJECT",
                "properties": {
                    "score": {"type": "NUMBER"},
                    "feedback": {"type": "STRING"},
                    "weak_topics": {
                        "type": "ARRAY",
                        "items": {"type": "STRING"},
                        "description": "Specific concepts or solving steps the student struggled with."
                    },
                    "strong_topics": {
                        "type": "ARRAY",
                        "items": {"type": "STRING"},
                        "description": "Specific concepts or solving steps the student demonstrated strong understanding of."
                    },
                    "is_correct": {"type": "BOOLEAN"}
                },
                "required": ["score", "feedback", "weak_topics", "strong_topics", "is_correct"]
            }
        )
    )
    return _normalize_evaluation(_parse_json_response(response.text))

# import os
# import re
# import json
# import io
# import base64
# import httpx
# from google import genai
# from google.genai import types
# from dotenv import load_dotenv
# from PIL import Image

# load_dotenv()

# # --- Configurations ---

# # Gemini requires v1beta for JSON schema generation
# gemini_client = genai.Client(http_options={'api_version': 'v1beta'})
# GEMINI_MODEL = 'gemini-2.5-flash'

# # Local Model Setup (Ollama default port)
# USE_LOCAL_MODEL = os.getenv("USE_LOCAL_MODEL", "false").lower() == "true"
# LOCAL_TEXT_MODEL = os.getenv("LOCAL_TEXT_MODEL", "llama3")
# LOCAL_VISION_MODEL = os.getenv("LOCAL_VISION_MODEL", "llava")
# OLLAMA_URL = "http://localhost:11434/api/generate"

# MATH_FORMATTING_RULE = """
# Formatting rule for math and formal notation:
# - Always wrap inline math expressions in single dollar signs, e.g., $\\Sigma$, $\\delta$, $\\varepsilon$, $q_0$, $\\mathcal{P}(Q)$.
# - Always wrap display equations or transition tables/derivations in double dollar signs, e.g., $$\\delta: Q \\times \\Sigma \\rightarrow Q$$.
# - Never write bare LaTeX commands outside dollar signs.
# """

# # Matches a single backslash NOT preceded by another backslash
# _SINGLE_BACKSLASH_RE = re.compile(r'(?<!\\)\\(?![\\"/bfnrtu])')


# def _parse_json_response(raw_text: str):
#     """Safely parses JSON responses, repairing unescaped LaTeX backslashes if needed."""
#     text = (raw_text or "").strip()

#     # Strip ```json ... ``` or ``` ... ``` wrappers if present
#     if text.startswith("```"):
#         text = re.sub(r"^```(?:json)?\s*", "", text)
#         text = re.sub(r"\s*```$", "", text).strip()

#     try:
#         return json.loads(text)
#     except json.JSONDecodeError:
#         # Escape backslashes that aren't valid JSON escape sequences (e.g. \Sigma, \delta, \varepsilon)
#         repaired = _SINGLE_BACKSLASH_RE.sub(r"\\\\", text)
#         try:
#             return json.loads(repaired)
#         except json.JSONDecodeError:
#             # Last-resort repair: double all backslashes
#             doubled = text.replace("\\", "\\\\")
#             return json.loads(doubled)


# async def _call_local_model(prompt: str, model: str, format_json: bool = False, image_bytes: bytes = None) -> str:
#     """Helper to route requests to a local Ollama instance."""
#     payload = {
#         "model": model,
#         "prompt": prompt,
#         "stream": False
#     }

#     if format_json:
#         payload["format"] = "json"

#     if image_bytes:
#         payload["images"] = [base64.b64encode(image_bytes).decode('utf-8')]

#     async with httpx.AsyncClient() as client:
#         response = await client.post(OLLAMA_URL, json=payload, timeout=120.0)
#         response.raise_for_status()
#         return response.json()["response"]


# def _normalize_evaluation(data: dict) -> dict:
#     """Ensures required evaluation keys exist cleanly."""
#     return {
#         "score": float(data.get("score", 0.0)),
#         "feedback": str(data.get("feedback", "")),
#         "weak_topics": list(data.get("weak_topics") or []),
#         "strong_topics": list(data.get("strong_topics") or []),
#         "is_correct": bool(data.get("is_correct", False)),
#     }


# # --- Agents ---

# async def planner_agent(topic: str, user_profile: list) -> dict:
#     """Agent 1: Generates the overview and breaks the topic into sequential sub-topics."""
#     prompt = f"""
#     You are an expert curriculum planner.
#     Topic: {topic}
#     Student's historical performance (weak & strong concepts): {user_profile}

#     Create a study plan. Break the topic into 3 to 5 logical sub-topics.
#     Prioritize or reinforce weak concepts where relevant, and build smoothly on strong concepts.
#     {MATH_FORMATTING_RULE}

#     Return ONLY a JSON object with this exact structure:
#     {{
#         "overview": "A brief summary of the whole session",
#         "subtopics": [
#             {{"title": "Subtopic 1", "description": "What this covers", "status": "pending"}},
#             {{"title": "Subtopic 2", "description": "What this covers", "status": "pending"}}
#         ]
#     }}
#     """

#     if USE_LOCAL_MODEL:
#         response_text = await _call_local_model(prompt, LOCAL_TEXT_MODEL, format_json=True)
#         return _parse_json_response(response_text)

#     response = await gemini_client.aio.models.generate_content(
#         model=GEMINI_MODEL,
#         contents=prompt,
#         config=types.GenerateContentConfig(response_mime_type="application/json")
#     )
#     return _parse_json_response(response.text)


# async def content_creator_agent(subtopic_title: str, subtopic_desc: str, overview: str) -> str:
#     """Agent 2: Generates material for ONE specific subtopic."""
#     prompt = f"""
#     You are an expert educator. We are currently studying: {overview}
#     Generate detailed, engaging study material ONLY for this specific subtopic:
#     Title: {subtopic_title}
#     Description: {subtopic_desc}

#     Format using markdown with clear headings, bullet points, and step-by-step worked examples.
#     Do not cover future subtopics.
#     {MATH_FORMATTING_RULE}
#     """

#     if USE_LOCAL_MODEL:
#         return await _call_local_model(prompt, LOCAL_TEXT_MODEL)

#     response = await gemini_client.aio.models.generate_content(
#         model=GEMINI_MODEL,
#         contents=prompt
#     )
#     return response.text


# async def interactive_tutor_agent(doubt: str, material: str, history: list) -> str:
#     """Agent 3: Answers user doubts strictly based on the current material."""
#     system_instruction = (
#         f"You are a helpful tutor. The student is reading this material: {material}. "
#         "Answer their doubts clearly, step by step, and concisely. "
#         "If they ask about something completely off-topic, gently guide them back.\n"
#         f"{MATH_FORMATTING_RULE}"
#     )

#     if USE_LOCAL_MODEL:
#         history_text = "\n".join([f"{msg['role'].capitalize()}: {msg['content']}" for msg in history])
#         prompt = f"{system_instruction}\n\nChat History:\n{history_text}\n\nStudent Doubt: {doubt}\n\nTutor:"
#         return await _call_local_model(prompt, LOCAL_TEXT_MODEL)

#     formatted_history = [{"role": msg["role"], "parts": [{"text": msg["content"]}]} for msg in history]

#     chat = gemini_client.aio.chats.create(
#         model=GEMINI_MODEL,
#         config=types.GenerateContentConfig(system_instruction=system_instruction),
#         history=formatted_history
#     )

#     response = await chat.send_message(doubt)
#     return response.text


# async def assessment_generator_agent(material: str, concept: str) -> list:
#     """Agent 4: Generates full problem-solving questions requiring step-by-step working."""
#     prompt = f"""
#     Based on the following learning material, generate 3 analytical, problem-solving questions
#     that require the student to write out a full step-by-step solving method, derivation, trace,
#     or formal construction in their notebook.
#     Do NOT generate multiple-choice questions or A/B/C/D options.

#     Main concept: {concept}

#     Material:
#     {material}

#     {MATH_FORMATTING_RULE}

#     You MUST output strictly in JSON format as an array of objects.
#     Each object must have these keys:
#     - "concept" (string): specific sub-concept tested
#     - "prompt" (string): clear problem statement asking for full step-by-step working/solution
#     - "expected_steps" (array of strings): key logical steps expected in a complete solution
#     - "solution_guide" (string): concise reference solution/method for grading
#     - "difficulty" (string: "easy", "medium", or "hard")
#     """

#     if USE_LOCAL_MODEL:
#         response_text = await _call_local_model(prompt, LOCAL_TEXT_MODEL, format_json=True)
#         return _parse_json_response(response_text)

#     response = await gemini_client.aio.models.generate_content(
#         model=GEMINI_MODEL,
#         contents=prompt,
#         config=types.GenerateContentConfig(
#             response_mime_type="application/json",
#             response_schema={
#                 "type": "ARRAY",
#                 "items": {
#                     "type": "OBJECT",
#                     "properties": {
#                         "concept": {"type": "STRING"},
#                         "prompt": {"type": "STRING"},
#                         "expected_steps": {
#                             "type": "ARRAY",
#                             "items": {"type": "STRING"}
#                         },
#                         "solution_guide": {"type": "STRING"},
#                         "difficulty": {"type": "STRING", "enum": ["easy", "medium", "hard"]}
#                     },
#                     "required": ["concept", "prompt", "expected_steps", "solution_guide", "difficulty"]
#                 }
#             }
#         )
#     )
#     return _parse_json_response(response.text)


# async def vision_evaluator_agent(image_bytes: bytes, session_questions: list) -> dict:
#     """Agent 5: Evaluates handwritten step-by-step solutions and identifies weak & strong concepts."""
#     prompt = f"""
#     You are an AI grader evaluating handwritten notebook solutions.
#     The student solved full problem-solving questions on paper and uploaded a photo of their working steps.
#     Here are the questions, expected steps, and reference solution guides:
#     {json.dumps(session_questions, indent=2)}

#     Carefully read the handwritten text, equations, state traces, or diagrams in the image.
#     Evaluate their solving method step by step:
#     - Identify "weak_topics": specific concepts or steps where they made errors, skipped key logic, or showed weak understanding.
#     - Identify "strong_topics": specific concepts or steps they solved accurately and understood well.

#     {MATH_FORMATTING_RULE}

#     Return your evaluation strictly in the following JSON format:
#     Required keys:
#     - "score" (number from 0 to 100)
#     - "feedback" (string): step-by-step feedback on their solving method, strengths, and areas to fix
#     - "weak_topics" (array of strings): concepts/steps needing improvement
#     - "strong_topics" (array of strings): concepts/steps demonstrated well
#     - "is_correct" (boolean): true if overall solution method and results are sound
#     """

#     if USE_LOCAL_MODEL:
#         response_text = await _call_local_model(prompt, LOCAL_VISION_MODEL, format_json=True, image_bytes=image_bytes)
#         return _normalize_evaluation(_parse_json_response(response_text))

#     img = Image.open(io.BytesIO(image_bytes))
#     response = await gemini_client.aio.models.generate_content(
#         model=GEMINI_MODEL,
#         contents=[prompt, img],
#         config=types.GenerateContentConfig(
#             response_mime_type="application/json",
#             response_schema={
#                 "type": "OBJECT",
#                 "properties": {
#                     "score": {"type": "NUMBER"},
#                     "feedback": {"type": "STRING"},
#                     "weak_topics": {
#                         "type": "ARRAY",
#                         "items": {"type": "STRING"},
#                         "description": "Specific concepts or solving steps the student struggled with."
#                     },
#                     "strong_topics": {
#                         "type": "ARRAY",
#                         "items": {"type": "STRING"},
#                         "description": "Specific concepts or solving steps the student demonstrated strong understanding of."
#                     },
#                     "is_correct": {"type": "BOOLEAN"}
#                 },
#                 "required": ["score", "feedback", "weak_topics", "strong_topics", "is_correct"]
#             }
#         )
#     )
#     return _normalize_evaluation(_parse_json_response(response.text))


# import os
# import json
# import io
# import base64
# import httpx
# from google import genai
# from google.genai import types
# from dotenv import load_dotenv
# from PIL import Image

# load_dotenv()

# # --- Configurations ---

# # Gemini requires v1beta for JSON schema generation
# gemini_client = genai.Client(http_options={'api_version': 'v1beta'})
# GEMINI_MODEL = 'gemini-2.5-flash'

# # Local Model Setup (Ollama default port)
# USE_LOCAL_MODEL = os.getenv("USE_LOCAL_MODEL", "false").lower() == "true"
# LOCAL_TEXT_MODEL = os.getenv("LOCAL_TEXT_MODEL", "llama3")
# LOCAL_VISION_MODEL = os.getenv("LOCAL_VISION_MODEL", "llava")
# OLLAMA_URL = "http://localhost:11434/api/generate"

# MATH_FORMATTING_RULE = """
# Formatting rule for math and formal notation:
# - Always wrap inline math expressions in single dollar signs, e.g., $\\Sigma$, $\\delta$, $\\varepsilon$, $q_0$, $\\mathcal{P}(Q)$.
# - Always wrap display equations or transition tables/derivations in double dollar signs, e.g., $$\\delta: Q \\times \\Sigma \\rightarrow Q$$.
# - Never write bare LaTeX commands outside dollar signs.
# """


# async def _call_local_model(prompt: str, model: str, format_json: bool = False, image_bytes: bytes = None) -> str:
#     """Helper to route requests to a local Ollama instance."""
#     payload = {
#         "model": model,
#         "prompt": prompt,
#         "stream": False
#     }

#     if format_json:
#         payload["format"] = "json"

#     if image_bytes:
#         payload["images"] = [base64.b64encode(image_bytes).decode('utf-8')]

#     async with httpx.AsyncClient() as client:
#         response = await client.post(OLLAMA_URL, json=payload, timeout=120.0)
#         response.raise_for_status()
#         return response.json()["response"]


# def _normalize_evaluation(data: dict) -> dict:
#     """Ensures required evaluation keys exist cleanly."""
#     return {
#         "score": float(data.get("score", 0.0)),
#         "feedback": str(data.get("feedback", "")),
#         "weak_topics": list(data.get("weak_topics") or []),
#         "strong_topics": list(data.get("strong_topics") or []),
#         "is_correct": bool(data.get("is_correct", False)),
#     }


# # --- Agents ---

# async def planner_agent(topic: str, user_profile: list) -> dict:
#     """Agent 1: Generates the overview and breaks the topic into sequential sub-topics."""
#     prompt = f"""
#     You are an expert curriculum planner.
#     Topic: {topic}
#     Student's historical performance (weak & strong concepts): {user_profile}

#     Create a study plan. Break the topic into 3 to 5 logical sub-topics.
#     Prioritize or reinforce weak concepts where relevant, and build smoothly on strong concepts.
#     {MATH_FORMATTING_RULE}

#     Return ONLY a JSON object with this exact structure:
#     {{
#         "overview": "A brief summary of the whole session",
#         "subtopics": [
#             {{"title": "Subtopic 1", "description": "What this covers", "status": "pending"}},
#             {{"title": "Subtopic 2", "description": "What this covers", "status": "pending"}}
#         ]
#     }}
#     """

#     if USE_LOCAL_MODEL:
#         response_text = await _call_local_model(prompt, LOCAL_TEXT_MODEL, format_json=True)
#         return json.loads(response_text)

#     response = await gemini_client.aio.models.generate_content(
#         model=GEMINI_MODEL,
#         contents=prompt,
#         config=types.GenerateContentConfig(response_mime_type="application/json")
#     )
#     return json.loads(response.text)


# async def content_creator_agent(subtopic_title: str, subtopic_desc: str, overview: str) -> str:
#     """Agent 2: Generates material for ONE specific subtopic."""
#     prompt = f"""
#     You are an expert educator. We are currently studying: {overview}
#     Generate detailed, engaging study material ONLY for this specific subtopic:
#     Title: {subtopic_title}
#     Description: {subtopic_desc}

#     Format using markdown with clear headings, bullet points, and step-by-step worked examples.
#     Do not cover future subtopics.
#     {MATH_FORMATTING_RULE}
#     """

#     if USE_LOCAL_MODEL:
#         return await _call_local_model(prompt, LOCAL_TEXT_MODEL)

#     response = await gemini_client.aio.models.generate_content(
#         model=GEMINI_MODEL,
#         contents=prompt
#     )
#     return response.text


# async def interactive_tutor_agent(doubt: str, material: str, history: list) -> str:
#     """Agent 3: Answers user doubts strictly based on the current material."""
#     system_instruction = (
#         f"You are a helpful tutor. The student is reading this material: {material}. "
#         "Answer their doubts clearly, step by step, and concisely. "
#         "If they ask about something completely off-topic, gently guide them back.\n"
#         f"{MATH_FORMATTING_RULE}"
#     )

#     if USE_LOCAL_MODEL:
#         history_text = "\n".join([f"{msg['role'].capitalize()}: {msg['content']}" for msg in history])
#         prompt = f"{system_instruction}\n\nChat History:\n{history_text}\n\nStudent Doubt: {doubt}\n\nTutor:"
#         return await _call_local_model(prompt, LOCAL_TEXT_MODEL)

#     formatted_history = [{"role": msg["role"], "parts": [{"text": msg["content"]}]} for msg in history]

#     chat = gemini_client.aio.chats.create(
#         model=GEMINI_MODEL,
#         config=types.GenerateContentConfig(system_instruction=system_instruction),
#         history=formatted_history
#     )

#     response = await chat.send_message(doubt)
#     return response.text


# async def assessment_generator_agent(material: str, concept: str) -> list:
#     """Agent 4: Generates full problem-solving questions requiring step-by-step working."""
#     prompt = f"""
#     Based on the following learning material, generate 3 analytical, problem-solving questions
#     that require the student to write out a full step-by-step solving method, derivation, trace,
#     or formal construction in their notebook.
#     Do NOT generate multiple-choice questions or A/B/C/D options.

#     Main concept: {concept}

#     Material:
#     {material}

#     {MATH_FORMATTING_RULE}

#     You MUST output strictly in JSON format as an array of objects.
#     Each object must have these keys:
#     - "concept" (string): specific sub-concept tested
#     - "prompt" (string): clear problem statement asking for full step-by-step working/solution
#     - "expected_steps" (array of strings): key logical steps expected in a complete solution
#     - "solution_guide" (string): concise reference solution/method for grading
#     - "difficulty" (string: "easy", "medium", or "hard")
#     """

#     if USE_LOCAL_MODEL:
#         response_text = await _call_local_model(prompt, LOCAL_TEXT_MODEL, format_json=True)
#         return json.loads(response_text)

#     response = await gemini_client.aio.models.generate_content(
#         model=GEMINI_MODEL,
#         contents=prompt,
#         config=types.GenerateContentConfig(
#             response_mime_type="application/json",
#             response_schema={
#                 "type": "ARRAY",
#                 "items": {
#                     "type": "OBJECT",
#                     "properties": {
#                         "concept": {"type": "STRING"},
#                         "prompt": {"type": "STRING"},
#                         "expected_steps": {
#                             "type": "ARRAY",
#                             "items": {"type": "STRING"}
#                         },
#                         "solution_guide": {"type": "STRING"},
#                         "difficulty": {"type": "STRING", "enum": ["easy", "medium", "hard"]}
#                     },
#                     "required": ["concept", "prompt", "expected_steps", "solution_guide", "difficulty"]
#                 }
#             }
#         )
#     )
#     return json.loads(response.text)


# async def vision_evaluator_agent(image_bytes: bytes, session_questions: list) -> dict:
#     """Agent 5: Evaluates handwritten step-by-step solutions and identifies weak & strong concepts."""
#     prompt = f"""
#     You are an AI grader evaluating handwritten notebook solutions.
#     The student solved full problem-solving questions on paper and uploaded a photo of their working steps.
#     Here are the questions, expected steps, and reference solution guides:
#     {json.dumps(session_questions, indent=2)}

#     Carefully read the handwritten text, equations, state traces, or diagrams in the image.
#     Evaluate their solving method step by step:
#     - Identify "weak_topics": specific concepts or steps where they made errors, skipped key logic, or showed weak understanding.
#     - Identify "strong_topics": specific concepts or steps they solved accurately and understood well.

#     {MATH_FORMATTING_RULE}

#     Return your evaluation strictly in the following JSON format:
#     Required keys:
#     - "score" (number from 0 to 100)
#     - "feedback" (string): step-by-step feedback on their solving method, strengths, and areas to fix
#     - "weak_topics" (array of strings): concepts/steps needing improvement
#     - "strong_topics" (array of strings): concepts/steps demonstrated well
#     - "is_correct" (boolean): true if overall solution method and results are sound
#     """

#     if USE_LOCAL_MODEL:
#         response_text = await _call_local_model(prompt, LOCAL_VISION_MODEL, format_json=True, image_bytes=image_bytes)
#         return _normalize_evaluation(json.loads(response_text))

#     img = Image.open(io.BytesIO(image_bytes))
#     response = await gemini_client.aio.models.generate_content(
#         model=GEMINI_MODEL,
#         contents=[prompt, img],
#         config=types.GenerateContentConfig(
#             response_mime_type="application/json",
#             response_schema={
#                 "type": "OBJECT",
#                 "properties": {
#                     "score": {"type": "NUMBER"},
#                     "feedback": {"type": "STRING"},
#                     "weak_topics": {
#                         "type": "ARRAY",
#                         "items": {"type": "STRING"},
#                         "description": "Specific concepts or solving steps the student struggled with."
#                     },
#                     "strong_topics": {
#                         "type": "ARRAY",
#                         "items": {"type": "STRING"},
#                         "description": "Specific concepts or solving steps the student demonstrated strong understanding of."
#                     },
#                     "is_correct": {"type": "BOOLEAN"}
#                 },
#                 "required": ["score", "feedback", "weak_topics", "strong_topics", "is_correct"]
#             }
#         )
#     )
#     return _normalize_evaluation(json.loads(response.text))

# import os
# import json
# import io
# import base64
# import httpx
# from google import genai
# from google.genai import types
# from dotenv import load_dotenv
# from PIL import Image

# load_dotenv()

# # --- Configurations ---

# # Gemini requires v1beta for JSON schema generation
# gemini_client = genai.Client(http_options={'api_version': 'v1beta'})
# GEMINI_MODEL = 'gemini-2.5-flash'

# # Local Model Setup (Ollama default port)
# USE_LOCAL_MODEL = os.getenv("USE_LOCAL_MODEL", "false").lower() == "true"
# LOCAL_TEXT_MODEL = os.getenv("LOCAL_TEXT_MODEL", "llama3")
# LOCAL_VISION_MODEL = os.getenv("LOCAL_VISION_MODEL", "llava")
# OLLAMA_URL = "http://localhost:11434/api/generate"


# async def _call_local_model(prompt: str, model: str, format_json: bool = False, image_bytes: bytes = None) -> str:
#     """Helper to route requests to a local Ollama instance."""
#     payload = {
#         "model": model,
#         "prompt": prompt,
#         "stream": False
#     }
    
#     if format_json:
#         payload["format"] = "json"
        
#     if image_bytes:
#         payload["images"] = [base64.b64encode(image_bytes).decode('utf-8')]

#     async with httpx.AsyncClient() as client:
#         response = await client.post(OLLAMA_URL, json=payload, timeout=120.0)
#         response.raise_for_status()
#         return response.json()["response"]


# # --- Agents ---

# async def planner_agent(topic: str, user_profile: list) -> dict:
#     """Agent 1: Generates the overview and breaks the topic into sequential sub-topics."""
#     prompt = f"""
#     You are an expert curriculum planner. 
#     Topic: {topic}
#     Student's historical performance: {user_profile}
    
#     Create a study plan. Break the topic into 3 to 5 logical sub-topics.
#     Return ONLY a JSON object with this exact structure:
#     {{
#         "overview": "A brief summary of the whole session",
#         "subtopics": [
#             {{"title": "Subtopic 1", "description": "What this covers", "status": "pending"}},
#             {{"title": "Subtopic 2", "description": "What this covers", "status": "pending"}}
#         ]
#     }}
#     """
    
#     if USE_LOCAL_MODEL:
#         response_text = await _call_local_model(prompt, LOCAL_TEXT_MODEL, format_json=True)
#         return json.loads(response_text)

#     response = await gemini_client.aio.models.generate_content(
#         model=GEMINI_MODEL,
#         contents=prompt,
#         config=types.GenerateContentConfig(response_mime_type="application/json")
#     )
#     return json.loads(response.text)


# async def content_creator_agent(subtopic_title: str, subtopic_desc: str, overview: str) -> str:
#     """Agent 2: Generates material for ONE specific subtopic."""
#     prompt = f"""
#     You are an expert educator. We are currently studying: {overview}
#     Generate detailed, engaging study material ONLY for this specific subtopic:
#     Title: {subtopic_title}
#     Description: {subtopic_desc}
    
#     Format using markdown. Do not cover future subtopics.
#     """
    
#     if USE_LOCAL_MODEL:
#         return await _call_local_model(prompt, LOCAL_TEXT_MODEL)

#     response = await gemini_client.aio.models.generate_content(
#         model=GEMINI_MODEL,
#         contents=prompt
#     )
#     return response.text


# async def interactive_tutor_agent(doubt: str, material: str, history: list) -> str:
#     """Agent 3: Answers user doubts strictly based on the current material."""
#     system_instruction = f"You are a helpful tutor. The student is reading this material: {material}. Answer their doubts clearly and concisely. If they ask about something completely off-topic, gently guide them back."
    
#     if USE_LOCAL_MODEL:
#         # Construct a raw text prompt with chat history for the local model
#         history_text = "\n".join([f"{msg['role'].capitalize()}: {msg['content']}" for msg in history])
#         prompt = f"{system_instruction}\n\nChat History:\n{history_text}\n\nStudent Doubt: {doubt}\n\nTutor:"
#         return await _call_local_model(prompt, LOCAL_TEXT_MODEL)

#     # Convert history for Gemini
#     formatted_history = [{"role": msg["role"], "parts": [{"text": msg["content"]}]} for msg in history]
    
#     chat = gemini_client.aio.chats.create(
#         model=GEMINI_MODEL,
#         config=types.GenerateContentConfig(system_instruction=system_instruction),
#         history=formatted_history
#     )
    
#     response = await chat.send_message(doubt)
#     return response.text


# async def assessment_generator_agent(material: str, concept: str) -> list:
#     """Agent 4: Creates questions based on the generated subtopic material."""
#     prompt = f"""
#     Based on the following learning material, generate 3 multiple-choice questions to test comprehension.
#     Main concept: {concept}
    
#     Material:
#     {material}
    
#     You MUST output strictly in JSON format. The JSON must be an array of objects. 
#     Each object must have these keys: "concept" (string), "prompt" (string), "options" (array of 4 strings), "correct_option" (integer 0-3), "explanation" (string), "difficulty" (string: easy, medium, or hard).
#     """
    
#     if USE_LOCAL_MODEL:
#         response_text = await _call_local_model(prompt, LOCAL_TEXT_MODEL, format_json=True)
#         return json.loads(response_text)

#     response = await gemini_client.aio.models.generate_content(
#         model=GEMINI_MODEL,
#         contents=prompt,
#         config=types.GenerateContentConfig(
#             response_mime_type="application/json",
#             response_schema={
#                 "type": "ARRAY",
#                 "items": {
#                     "type": "OBJECT",
#                     "properties": {
#                         "concept": {"type": "STRING"},
#                         "prompt": {"type": "STRING"},
#                         "options": {"type": "ARRAY", "items": {"type": "STRING"}},
#                         "correct_option": {"type": "INTEGER", "description": "Index of the correct option (0-3)"},
#                         "explanation": {"type": "STRING"},
#                         "difficulty": {"type": "STRING", "enum": ["easy", "medium", "hard"]}
#                     },
#                     "required": ["concept", "prompt", "options", "correct_option", "explanation", "difficulty"]
#                 }
#             }
#         )
#     )
#     return json.loads(response.text)


# async def vision_evaluator_agent(image_bytes: bytes, session_questions: list) -> dict:
#     """Agent 5: Uses a Vision model to read handwritten notes, compare them to questions, and evaluate."""
#     prompt = f"""
#     You are an AI grader. The user has uploaded an image of their handwritten answers to a quiz.
#     Here are the original questions and correct answers for context:
#     {json.dumps(session_questions, indent=2)}
    
#     Read the handwritten text in the image. Evaluate if their answers are correct.
#     Return your evaluation strictly in the following JSON format. Identify any specific sub-concepts they struggled with.
#     Required keys: "score" (number), "feedback" (string), "weak_topics" (array of strings), "is_correct" (boolean).
#     """

#     if USE_LOCAL_MODEL:
#         response_text = await _call_local_model(prompt, LOCAL_VISION_MODEL, format_json=True, image_bytes=image_bytes)
#         return json.loads(response_text)

#     img = Image.open(io.BytesIO(image_bytes))
#     response = await gemini_client.aio.models.generate_content(
#         model=GEMINI_MODEL,
#         contents=[prompt, img],
#         config=types.GenerateContentConfig(
#             response_mime_type="application/json",
#             response_schema={
#                 "type": "OBJECT",
#                 "properties": {
#                     "score": {"type": "NUMBER"},
#                     "feedback": {"type": "STRING"},
#                     "weak_topics": {
#                         "type": "ARRAY", 
#                         "items": {"type": "STRING"},
#                         "description": "Specific concepts the student got wrong and needs to review."
#                     },
#                     "is_correct": {"type": "BOOLEAN"}
#                 },
#                 "required": ["score", "feedback", "weak_topics", "is_correct"]
#             }
#         )
#     )
#     return json.loads(response.text)