"""Extract locally from Office documents without evaluating embedded content."""
import argparse
import json
import os
from pathlib import Path, PurePosixPath
import posixpath
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from xml.etree import ElementTree as ET
from zipfile import BadZipFile, ZipFile


def name(tag):
    return tag.rsplit("}", 1)[-1]


class OfficePackage:
    def __init__(self, archive):
        self.archive = archive
        self.remaining = 64 * 1024 * 1024

    def xml(self, filename):
        entry = self.archive.getinfo(filename)
        if entry.file_size > min(self.remaining, 20 * 1024 * 1024):
            raise ValueError("Office 文档的正文 XML 超出处理上限，请分卷。")
        data = self.archive.read(entry)
        self.remaining -= len(data)
        markup = data.replace(b"\x00", b"")
        if b"<!DOCTYPE" in markup or b"<!ENTITY" in markup:
            raise ValueError("Office 文档包含不受支持的 XML 声明。")
        return ET.fromstring(data)


def paragraph_text(paragraph):
    pieces = []
    for node in paragraph.iter():
        if name(node.tag) == "t" and node.text:
            pieces.append(node.text)
        elif name(node.tag) == "tab":
            pieces.append("\t")
        elif name(node.tag) == "br" and node is not paragraph:
            pieces.append("\n")
    return "".join(pieces).splitlines()


def collect(elements, number):
    lines = []
    has_objects = False
    for element in elements:
        for node in element.iter():
            kind = name(node.tag)
            if kind == "p":
                lines.extend(line.strip() for line in paragraph_text(node) if line.strip())
            if kind in {"drawing", "pic", "pict", "graphicFrame", "object", "oMath", "oMathPara"}:
                has_objects = True
    issue = "含公式对象、图形或复杂表格，请对照原件核对。" if has_objects else None
    if not lines:
        issue = "未提取到正文文字，请打开原件核对。"
    return {"number": number, "lines": lines, "issue": issue}


def word_units(package, first, last):
    body = next((node for node in package.xml("word/document.xml") if name(node.tag) == "body"), None)
    if body is None:
        raise ValueError("DOCX 缺少正文。")
    blocks = [node for node in body if name(node.tag) != "sectPr"]
    size = 40
    total = (len(blocks) + size - 1) // size
    check_range(last, total, "正文分组")
    return [collect(blocks[(number - 1) * size:number * size], number) for number in range(first, last + 1)]


def check_range(last, total, label):
    if last > total:
        raise ValueError(f"该文件共 {total} 个{label}，请调整 lastPage。")


def slide_units(package, first, last):
    presentation = package.xml("ppt/presentation.xml")
    slide_list = next((node for node in presentation if name(node.tag) == "sldIdLst"), [])
    check_range(last, len(slide_list), "幻灯片")
    relationships = package.xml("ppt/_rels/presentation.xml.rels")
    targets = {node.get("Id"): node.get("Target", "") for node in relationships
               if node.get("TargetMode") != "External" and node.get("Type", "").endswith("/slide")}
    units = []
    for number in range(first, last + 1):
        slide = slide_list[number - 1]
        relation = next((value for key, value in slide.attrib.items() if key.endswith("}id")), None)
        target = targets.get(relation, "")
        filename = posixpath.normpath(target.lstrip("/") if target.startswith("/") else "ppt/" + target)
        if PurePosixPath(filename).parent != PurePosixPath("ppt/slides") or not filename.endswith(".xml"):
            raise ValueError(f"幻灯片 {number} 缺少可读取的内部正文。")
        units.append(collect([package.xml(filename)], number))
    return units


def extract_modern(source, first, last):
    with ZipFile(source) as archive:
        package = OfficePackage(archive)
        if source.suffix.lower() == ".docx":
            return {"unit": "word-block", "pages": word_units(package, first, last)}
        return {"unit": "slide", "pages": slide_units(package, first, last)}


def extract(source, first, last):
    extension = source.suffix.lower()
    if extension in {".docx", ".pptx"}:
        return extract_modern(source, first, last)
    if extension not in {".doc", ".ppt"}:
        raise ValueError("Office 文件扩展名无效。")
    converter = os.environ.get("TEXTBOOK_SOFFICE") or shutil.which("soffice.com") or shutil.which("soffice")
    if not converter and os.name == "nt" and os.environ.get("ProgramFiles"):
        default = Path(os.environ["ProgramFiles"]) / "LibreOffice/program/soffice.com"
        if default.is_file():
            converter = str(default)
    if not converter:
        raise ValueError("旧版 DOC/PPT 需要 LibreOffice。请设置 TEXTBOOK_SOFFICE，或另存为 DOCX/PPTX 后重试。")
    output_format = "docx" if extension == ".doc" else "pptx"
    with TemporaryDirectory(prefix="textbook-office-") as directory:
        output = Path(directory)
        subprocess.run([converter, "-env:UserInstallation=" + (output / "profile").as_uri(),
                        "--headless", "--convert-to", output_format, "--outdir", directory, str(source)],
                       timeout=120, check=True, capture_output=True)
        converted = output / f"{source.stem}.{output_format}"
        if not converted.is_file():
            raise ValueError("LibreOffice 未生成转换文件，请检查原件是否损坏或加密。")
        return extract_modern(converted, first, last)


if __name__ == "__main__":
    arguments = argparse.ArgumentParser()
    arguments.add_argument("source", type=Path)
    arguments.add_argument("first", type=int)
    arguments.add_argument("last", type=int)
    args = arguments.parse_args()
    try:
        if not 1 <= args.first <= args.last:
            raise ValueError("提取范围无效。")
        print(json.dumps(extract(args.source.resolve(), args.first, args.last), ensure_ascii=False))
    except (OSError, BadZipFile, KeyError, ValueError, ET.ParseError, subprocess.SubprocessError) as error:
        print(f"Office 提取失败。{error}", file=sys.stderr)
        sys.exit(1)
