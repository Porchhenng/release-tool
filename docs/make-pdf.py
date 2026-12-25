# /// script
# dependencies = ["reportlab", "markdown-it-py"]
# ///
# Makes a PDF from a guide. It needs uv, and a Mac, because it uses the fonts of macOS.
#   uv run docs/make-pdf.py docs/new-project.md guide.pdf
import html, re, sys
from markdown_it import MarkdownIt
from reportlab.lib.pagesizes import A4
from reportlab.lib.colors import HexColor as C, white
from reportlab.lib.units import mm
from reportlab.lib.styles import ParagraphStyle as S
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas
from reportlab.platypus import SimpleDocTemplate, Paragraph, Table, TableStyle, Preformatted, Spacer, KeepTogether, PageBreak, HRFlowable, Flowable

source, target = sys.argv[1:3]
fonts = "/System/Library/Fonts/"
for name, file, index in [("A", "Supplemental/Arial.ttf", 0), ("AB", "Supplemental/Arial Bold.ttf", 0), ("M", "Menlo.ttc", 0), ("MB", "Menlo.ttc", 1)]:
    pdfmetrics.registerFont(TTFont(name, fonts + file, subfontIndex=index))
pdfmetrics.registerFontFamily("A", normal="A", bold="AB", italic="A", boldItalic="AB")
navy, red, grey, line, dark = C("#1f3a5f"), C("#d0402b"), C("#5b6673"), C("#c9d1da"), C("#26313d")
W = A4[0] - 40 * mm
LABEL = 25 * mm

title = S("title", fontName="AB", fontSize=25, leading=31, textColor=navy, spaceAfter=10)
number = S("number", fontName="AB", fontSize=10, leading=14, textColor=red)
head = S("head", fontName="AB", fontSize=20, leading=25, textColor=navy, spaceAfter=5)
goal = S("goal", fontName="A", fontSize=12, leading=17, textColor=grey, spaceAfter=8)
body = S("body", fontName="A", fontSize=10.3, leading=15, spaceAfter=9)
small = S("small", parent=body, fontSize=8.6, leading=12, spaceAfter=5, textColor=grey)
cell = S("cell", fontName="A", fontSize=9.2, leading=12.8)
label = S("label", fontName="AB", fontSize=8.6, leading=12, textColor=grey)
mono = S("mono", fontName="M", fontSize=8, leading=11.6)
# The line that proves that a command worked.
proof = re.compile(r"^(Published|Running on|Dry run:|All checks were|Wrote: delivery|✓ (Squashed|Merged)|\[develop|Switched| \* \[new|PR_TITLE|sync hooks|https://\S+/pull/|dev/v1\.0\.0-2 from)")

class Start(Flowable):
    """Marks the page on which a step starts."""
    def __init__(self, step): super().__init__(); self.step = step
    def wrap(self, *_): return 0, 0
    def draw(self): self.canv.step, self.canv.step_page = self.step, self.canv._pageNumber

def inline(token, code="#a33319", size=None):
    out = ""
    for part in token.children:
        if part.type == "code_inline":
            out += f'<font name="M" size="{size or 8.8}" color="{code}">{html.escape(part.content)}</font>'
        elif part.type == "strong_open": out += "<b><u>"
        elif part.type == "strong_close": out += "</u></b>"
        elif part.type == "text": out += html.escape(part.content)
        elif part.type == "softbreak": out += " "
    return out

def wrap(text, width, char):
    lines = []
    for row in text.rstrip().split("\n"):
        while len(row) > width / char:
            cut = row.rfind(" ", 0, int(width / char))
            lines.append(row[:cut]); row = "  " + row[cut + 1:]
        lines.append(row)
    return lines

def box(text, kind, width):
    if kind == "output":
        rows = [Paragraph(re.sub(r"^ +| {2,}", lambda m: "&nbsp;" * len(m[0]), html.escape(row)) or "&nbsp;",
                S("o", parent=mono, fontName="MB" if proof.match(row) else "M", textColor=C("#8fe3a8") if proof.match(row) else C("#d5dbe2")))
                for row in wrap(text, width - 20, 4.82)]
        fill = dark
    else:
        big = S("s", parent=mono, fontName="MB", fontSize=9.6, leading=14, textColor=navy) if kind == "sh" else mono
        rows = [Preformatted("\n".join(wrap(text, width - 22, 5.8 if kind == "sh" else 4.82)), big)]
        fill = C("#eef2f6")
    made = Table([[rows]], colWidths=[width])
    style = [("BACKGROUND", (0, 0), (-1, -1), fill), ("LEFTPADDING", (0, 0), (-1, -1), 10), ("TOPPADDING", (0, 0), (-1, -1), 7), ("BOTTOMPADDING", (0, 0), (-1, -1), 8)]
    if kind == "sh": style.append(("LINEBEFORE", (0, 0), (0, -1), 3, red))
    made.setStyle(TableStyle(style))
    return made

def card(command, texts, output, before):
    """One command: what you type, what it does, and what you see."""
    inner = W - LABEL
    rows = [[Paragraph("Run", S("r", parent=label, textColor=red)), box(command, "sh", inner)]]
    if texts: rows.append([Paragraph("What it does", label), [Paragraph(text, S("t", parent=body, spaceAfter=0)) for text in texts]])
    if output: rows.append([Paragraph("You see", label), box(output, "output", inner)])
    made = Table(rows, colWidths=[LABEL, inner])
    made.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (0, 0), 8), ("TOPPADDING", (1, 0), (1, 0), 0), ("TOPPADDING", (0, 1), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 9)]))
    return KeepTogether(([before] if before else []) + [Spacer(1, 8), made, Spacer(1, 12)])

def table(rows, width, tiny):
    size = 8 if tiny else 9.2
    longest = [max(min(len(row[i].content), 58) for row in rows) + 7 for i in range(len(rows[0]))]
    data = [[Paragraph(inline(it, "#ffffff" if y == 0 else "#a33319", size - 1), S("c", parent=cell, fontSize=size, leading=size * 1.4,
            fontName="AB" if y == 0 else "A", textColor=white if y == 0 else C("#111111"))) for it in row] for y, row in enumerate(rows)]
    made = Table(data, colWidths=[width * n / sum(longest) for n in longest], repeatRows=1)
    made.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), navy), ("GRID", (0, 0), (-1, -1), .5, line), ("ROWBACKGROUNDS", (0, 1), (-1, -1), [white, C("#f6f8fa")]),
        ("VALIGN", (0, 0), (-1, -1), "TOP"), ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 6)]))
    return made

tokens = MarkdownIt().enable("table").parse(open(source).read())
story, quote, name, i, first = [], None, "", 0, True
while i < len(tokens):
    it, out = tokens[i], story if quote is None else quote
    if it.type == "heading_open":
        text = tokens[i + 1]
        if it.tag == "h1": name = text.content; story.append(Paragraph(inline(text), title))
        else:
            step = re.match(r"(Step \d+): (.*)", text.content)
            if first: story.append(Spacer(1, 16)); first = False
            else: story.append(PageBreak())
            story.append(Start(step[1] if step else None))
            if step: story.append(Paragraph(step[1].upper(), number))
            story.append(Paragraph(html.escape(step[2]) if step else inline(text, size=17), head))
            if not (tokens[i + 4].type == "inline" and tokens[i + 4].content.startswith("*")): story.append(Spacer(1, 6))
        i += 2
    elif it.type == "blockquote_open": quote = []
    elif it.type == "blockquote_close":
        made = Table([[quote]], colWidths=[W - 8 * mm], hAlign="RIGHT")
        made.setStyle(TableStyle([("LINEBEFORE", (0, 0), (0, -1), 1.5, line), ("LEFTPADDING", (0, 0), (-1, -1), 10)]))
        story += [Spacer(1, 6), made]; quote = None
    elif it.type == "paragraph_open":
        text = tokens[i + 1]
        if text.content.startswith("*") and not text.content.startswith("**"):
            story += [Paragraph(inline(text, size=10.5), goal), HRFlowable(width="100%", thickness=1, color=line, spaceAfter=12)]
        elif text.content != "Output:":
            out.append(Paragraph(inline(text, size=7.6 if quote is not None else None), S("p", parent=small if quote is not None else body, keepWithNext=int(quote is None and text.content.endswith(":")))))
        i += 2
    elif it.type == "fence" and it.info == "sh":
        texts, output = [], None
        while i + 1 < len(tokens):
            after = tokens[i + 1]
            if after.type == "paragraph_open":
                if tokens[i + 2].content != "Output:": texts.append(inline(tokens[i + 2]))
                i += 3
            else:
                if after.type == "fence" and after.info == "output": output = after.content; i += 1
                break
        # A sentence that ends in a colon stays with its command.
        lead = story.pop() if isinstance(story[-1], Paragraph) and story[-1].style.keepWithNext else None
        story.append(card(it.content, texts, output, lead))
    elif it.type == "fence": story += [box(it.content, it.info, W), Spacer(1, 14)]
    elif it.type == "table_open":
        rows = []
        while tokens[i].type != "table_close":
            if tokens[i].type == "tr_open": rows.append([])
            if tokens[i].type in ("th_open", "td_open"): rows[-1].append(tokens[i + 1])
            i += 1
        out += [table(rows, W - (14 * mm if quote is not None else 0), quote is not None), Spacer(1, 4 if quote is not None else 16)]
    i += 1

class Numbered(Canvas):
    """Writes "page 2 of 9", which needs the number of pages at the end."""
    pages = None
    def showPage(self): self.pages = (self.pages or []) + [dict(self.__dict__)]; self._startPage()
    def save(self):
        every = self.pages
        for page in every:
            self.__dict__.update(page)
            self.setFont("A", 8); self.setFillColor(grey)
            self.drawString(20 * mm, 11 * mm, name); self.drawRightString(A4[0] - 20 * mm, 11 * mm, f"{self._pageNumber} / {len(every)}")
            if getattr(self, "step", None) and self.step_page != self._pageNumber:
                self.setFont("AB", 10); self.setFillColor(red); self.drawString(20 * mm, A4[1] - 16 * mm, self.step.upper())
                self.setFont("A", 10); self.setFillColor(grey); self.drawString(35 * mm, A4[1] - 16 * mm, "continued")
            super().showPage()
        super().save()

SimpleDocTemplate(target, pagesize=A4, leftMargin=20 * mm - 6, rightMargin=20 * mm - 6, topMargin=18 * mm, bottomMargin=20 * mm, title=name).build(story, canvasmaker=Numbered)
