from html import escape
from io import BytesIO
import re

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, Preformatted, SimpleDocTemplate, Spacer, Table, TableStyle

_LATEX_REPLACEMENTS = (
    (r"\\boldsymbol\{([^{}]+)\}", r"\1"),
    (r"\\mathbf\{([^{}]+)\}", r"\1"),
    (r"\\mathrm\{([^{}]+)\}", r"\1"),
    (r"\\mathbb\{R\}", "R"),
    (r"\\mathbb\{N\}", "N"),
    (r"\\mathbb\{E\}", "E"),
    (r"\\theta", "θ"),
    (r"\\alpha", "α"),
    (r"\\beta", "β"),
    (r"\\gamma", "γ"),
    (r"\\lambda", "λ"),
    (r"\\mu", "μ"),
    (r"\\sigma", "σ"),
    (r"\\pi", "π"),
    (r"\\epsilon", "ε"),
    (r"\\sum", "Σ"),
    (r"\\prod", "Π"),
    (r"\\int", "∫"),
    (r"\\infty", "∞"),
    (r"\\leq", "≤"),
    (r"\\le\b", "≤"),
    (r"\\geq", "≥"),
    (r"\\ge\b", "≥"),
    (r"\\neq", "≠"),
    (r"\\approx", "≈"),
    (r"\\times", "×"),
    (r"\\cdot", "·"),
    (r"\\in\b", "∈"),
    (r"\\rightarrow", "→"),
    (r"\\to\b", "→"),
    (r"\\nabla", "∇"),
    (r"\\partial", "∂"),
    (r"\\sqrt", "√"),
    (r"\\dots", "..."),
    (r"\\left", ""),
    (r"\\right", ""),
    (r"\\frac\{([^{}]+)\}\{([^{}]+)\}", r"(\1)/(\2)"),
)


def _readable_math(text: str) -> str:
    cleaned = text.replace("$$", "").replace("$", "")
    for pattern, repl in _LATEX_REPLACEMENTS:
        cleaned = re.sub(pattern, repl, cleaned)
    return cleaned


def _inline_markup(text: str, code_color: str = "#B91C1C") -> str:
    readable = escape(_readable_math(text))
    readable = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", readable)
    readable = re.sub(
        r"`([^`]+?)`",
        rf'<font name="Courier" color="{code_color}">\1</font>',
        readable,
    )
    return readable


def _classify_section_tone(heading: str) -> str:
    lower = heading.lower()
    if any(k in lower for k in ("trap", "bug", "mistake", "checklist", "pitfall", "error")):
        return "trap"
    if any(k in lower for k in ("q&a", "viva", "self-check", "rapid", "quiz")):
        return "qa"
    if any(k in lower for k in ("matrix", "table", "formula", "comparison", "spot")):
        return "table"
    return "blue"


def render_cheat_sheet_pdf(
    title: str,
    subject: str,
    tier_label: str,
    tier_reason: str,
    content_markdown: str,
    learner_name: str | None = None,
) -> bytes:
    buffer = BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=14 * mm,
        rightMargin=14 * mm,
        topMargin=14 * mm,
        bottomMargin=14 * mm,
        title=title,
    )
    styles = getSampleStyleSheet()
    navy = colors.HexColor("#0F172A")
    blue = colors.HexColor("#2563EB")
    blue_bg = colors.HexColor("#EFF6FF")
    red = colors.HexColor("#DC2626")
    red_bg = colors.HexColor("#FEF2F2")
    indigo = colors.HexColor("#4F46E5")
    indigo_bg = colors.HexColor("#EEF2FF")
    emerald = colors.HexColor("#059669")
    slate_header = colors.HexColor("#1E293B")
    slate_text = colors.HexColor("#1E293B")
    muted = colors.HexColor("#475569")
    zebra = colors.HexColor("#F8FAFC")
    code_bg = colors.HexColor("#F1F5F9")
    border_slate = colors.HexColor("#CBD5E1")

    h1_style = ParagraphStyle("LAITTitle", parent=styles["Heading1"], fontName="Helvetica-Bold", fontSize=15, leading=19, textColor=colors.white, spaceAfter=2)
    sub_style = ParagraphStyle("LAITSub", parent=styles["Normal"], fontSize=9, leading=13, textColor=colors.HexColor("#BFDBFE"))
    sec_blue_style = ParagraphStyle("LAITSecBlue", parent=styles["Heading2"], fontName="Helvetica-Bold", fontSize=11, leading=15, textColor=navy)
    sec_red_style = ParagraphStyle("LAITSecRed", parent=styles["Heading2"], fontName="Helvetica-Bold", fontSize=10.5, leading=14, textColor=colors.HexColor("#991B1B"))
    sec_qa_style = ParagraphStyle("LAITSecQA", parent=styles["Heading2"], fontName="Helvetica-Bold", fontSize=11, leading=15, textColor=colors.HexColor("#065F46"))
    h3_style = ParagraphStyle("LAITH3", parent=styles["Heading3"], fontName="Helvetica-Bold", fontSize=10.2, leading=13.5, textColor=blue, spaceBefore=5, spaceAfter=3)
    body_style = ParagraphStyle("LAITBody", parent=styles["BodyText"], fontSize=9.2, leading=13.2, textColor=slate_text, spaceAfter=3.5)
    bullet_style = ParagraphStyle("LAITBullet", parent=body_style, leftIndent=11, firstLineIndent=-8, spaceAfter=3)
    table_hdr_style = ParagraphStyle("LAITTblHdr", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=8.8, leading=12, textColor=colors.white)
    table_cell_style = ParagraphStyle("LAITTblCell", parent=styles["Normal"], fontSize=8.6, leading=12, textColor=slate_text)
    meta_style = ParagraphStyle("LAITMeta", parent=styles["Normal"], fontSize=8.5, leading=12, textColor=muted, spaceAfter=5)
    code_style = ParagraphStyle("LAITCode", parent=styles["Code"], fontName="Courier", fontSize=7.8, leading=10.5, textColor=slate_text)

    story = []
    banner_rows = [
        [Paragraph(escape(title.upper()), h1_style)],
        [
            Paragraph(
                escape(
                    f"Adaptive Blueprint • Subject: {subject} • Tier: {tier_label}"
                    + (f" • Learner: {learner_name}" if learner_name else "")
                ),
                sub_style,
            )
        ],
    ]
    banner = Table(banner_rows, colWidths=[doc.width])
    banner.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), navy),
        ("LEFTPADDING", (0, 0), (-1, -1), 12),
        ("RIGHTPADDING", (0, 0), (-1, -1), 12),
        ("TOPPADDING", (0, 0), (-1, 0), 10),
        ("BOTTOMPADDING", (0, -1), (-1, -1), 9),
    ]))
    story.append(banner)
    story.append(Spacer(1, 5))
    story.append(Paragraph(escape(tier_reason), meta_style))

    lines = content_markdown.splitlines()
    table_buffer: list[list[str]] = []
    trap_items: list[Paragraph] = []
    quote_items: list[str] = []
    code_lines: list[str] = []
    in_code_block = False
    current_tone = "blue"

    def flush_trap_box():
        nonlocal trap_items
        if not trap_items:
            return
        box = Table([[item] for item in trap_items], colWidths=[doc.width])
        box.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), red_bg),
            ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#FECACA")),
            ("LINEBEFORE", (0, 0), (0, -1), 3.2, red),
            ("LEFTPADDING", (0, 0), (-1, -1), 10),
            ("RIGHTPADDING", (0, 0), (-1, -1), 10),
            ("TOPPADDING", (0, 0), (-1, 0), 7),
            ("BOTTOMPADDING", (0, -1), (-1, -1), 7),
            ("TOPPADDING", (0, 1), (-1, -1), 2),
            ("BOTTOMPADDING", (0, 0), (-1, -2), 2),
        ]))
        story.append(box)
        story.append(Spacer(1, 6))
        trap_items = []

    def flush_quote_box():
        nonlocal quote_items
        if not quote_items:
            return
        text = " ".join(quote_items)
        box = Table([[Paragraph(_inline_markup(text, code_color="#3730A3"), body_style)]], colWidths=[doc.width])
        box.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), indigo_bg),
            ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#C7D2FE")),
            ("LINEBEFORE", (0, 0), (0, -1), 3.2, indigo),
            ("LEFTPADDING", (0, 0), (-1, -1), 10),
            ("RIGHTPADDING", (0, 0), (-1, -1), 10),
            ("TOPPADDING", (0, 0), (-1, -1), 6),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ]))
        story.append(box)
        story.append(Spacer(1, 5))
        quote_items = []

    def flush_code_box():
        nonlocal code_lines
        if not code_lines:
            return
        block = Preformatted("\n".join(code_lines), code_style)
        box = Table([[block]], colWidths=[doc.width])
        box.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), code_bg),
            ("BOX", (0, 0), (-1, -1), 0.6, border_slate),
            ("LEFTPADDING", (0, 0), (-1, -1), 8),
            ("RIGHTPADDING", (0, 0), (-1, -1), 8),
            ("TOPPADDING", (0, 0), (-1, -1), 6),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ]))
        story.append(Spacer(1, 3))
        story.append(box)
        story.append(Spacer(1, 5))
        code_lines = []

    def flush_table():
        nonlocal table_buffer
        if len(table_buffer) >= 2:
            cleaned_rows = [
                row for row in table_buffer
                if not all(re.fullmatch(r"[:\-\s]+", cell or "") for cell in row)
            ]
            if cleaned_rows:
                col_count = max(len(r) for r in cleaned_rows)
                norm_rows = []
                for row_idx, row in enumerate(cleaned_rows):
                    style = table_hdr_style if row_idx == 0 else table_cell_style
                    code_col = "#93C5FD" if row_idx == 0 else "#B91C1C"
                    norm_rows.append([
                        Paragraph(_inline_markup(row[c] if c < len(row) else "", code_color=code_col), style)
                        for c in range(col_count)
                    ])
                col_w = doc.width / max(col_count, 1)
                tbl = Table(norm_rows, colWidths=[col_w] * col_count, repeatRows=1)
                tbl_cmds = [
                    ("BACKGROUND", (0, 0), (-1, 0), slate_header),
                    ("GRID", (0, 0), (-1, -1), 0.5, border_slate),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 6),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                    ("TOPPADDING", (0, 0), (-1, -1), 5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ]
                for idx in range(1, len(norm_rows)):
                    tbl_cmds.append(("BACKGROUND", (0, idx), (-1, idx), zebra if idx % 2 == 1 else colors.white))
                tbl.setStyle(TableStyle(tbl_cmds))
                story.append(Spacer(1, 3))
                story.append(tbl)
                story.append(Spacer(1, 6))
        table_buffer = []

    def append_section_bar(title_text: str, tone: str):
        accent = red if tone == "trap" else emerald if tone == "qa" else blue
        bg = red_bg if tone == "trap" else colors.HexColor("#ECFDF5") if tone == "qa" else blue_bg
        p_style = sec_red_style if tone == "trap" else sec_qa_style if tone == "qa" else sec_blue_style
        bar = Table([[Paragraph(_inline_markup(title_text, code_color="#1D4ED8"), p_style)]], colWidths=[doc.width])
        bar.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), bg),
            ("LINEBEFORE", (0, 0), (0, -1), 3.6, accent),
            ("LEFTPADDING", (0, 0), (-1, -1), 9),
            ("RIGHTPADDING", (0, 0), (-1, -1), 9),
            ("TOPPADDING", (0, 0), (-1, -1), 5),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ]))
        story.append(Spacer(1, 4))
        story.append(bar)
        story.append(Spacer(1, 5))

    for raw_line in lines:
        stripped = raw_line.strip()
        if stripped.startswith("```"):
            flush_table()
            flush_quote_box()
            flush_trap_box()
            if in_code_block:
                flush_code_box()
                in_code_block = False
            else:
                in_code_block = True
            continue
        if in_code_block:
            code_lines.append(raw_line.rstrip())
            continue

        if stripped.startswith("|") and stripped.endswith("|"):
            flush_quote_box()
            flush_trap_box()
            safe_row = re.sub(
                r"(?<!\$)\$(?!\$)([^\n$]+?)(?<!\$)\$(?!\$)",
                lambda m: "$" + re.sub(r"(?<!\\)\|", "¦", m.group(1)) + "$",
                stripped,
            )
            cells = [cell.strip().replace("¦", "|") for cell in safe_row.strip("|").split("|")]
            table_buffer.append(cells)
            continue
        flush_table()

        if stripped.startswith(">"):
            flush_trap_box()
            quote_items.append(stripped.lstrip(">").strip())
            continue
        flush_quote_box()

        if not stripped:
            flush_trap_box()
            continue

        if stripped.startswith("## "):
            flush_trap_box()
            heading = stripped[3:].strip()
            current_tone = _classify_section_tone(heading)
            append_section_bar(heading, current_tone)
        elif stripped.startswith("### ") or stripped.startswith("# "):
            flush_trap_box()
            heading_text = stripped[4:] if stripped.startswith("### ") else stripped[2:]
            story.append(Paragraph(_inline_markup(heading_text), h3_style))
        elif current_tone == "trap" and (stripped.startswith("- ") or stripped.startswith("* ") or re.match(r"^\d+\.\s+", stripped)):
            item_text = re.sub(r"^(?:[-*]|\d+\.)\s+", "", stripped)
            prefix = stripped.split(" ", 1)[0] if re.match(r"^\d+\.", stripped) else "•"
            trap_items.append(Paragraph(f"<b>{escape(prefix)}</b>  {_inline_markup(item_text)}", bullet_style))
        elif stripped.startswith("- ") or stripped.startswith("* "):
            story.append(Paragraph(f"•  {_inline_markup(stripped[2:])}", bullet_style))
        else:
            flush_trap_box()
            story.append(Paragraph(_inline_markup(stripped), body_style))

    flush_code_box()
    flush_quote_box()
    flush_trap_box()
    flush_table()
    doc.build(story)
    return buffer.getvalue()
