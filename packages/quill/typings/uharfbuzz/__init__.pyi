# uharfbuzz is compiled and ships no types; these cover the parts quill uses.

class Blob:
    @staticmethod
    def from_file_path(path: str) -> Blob: ...

class Face:
    def __init__(self, blob: Blob) -> None: ...
    @property
    def upem(self) -> int: ...

class Font:
    def __init__(self, face: Face) -> None: ...

class GlyphInfo:
    codepoint: int
    cluster: int

class GlyphPosition:
    x_advance: int
    y_advance: int
    x_offset: int
    y_offset: int

class Buffer:
    def __init__(self) -> None: ...
    def add_str(self, text: str) -> None: ...
    def guess_segment_properties(self) -> None: ...
    @property
    def glyph_infos(self) -> list[GlyphInfo]: ...
    @property
    def glyph_positions(self) -> list[GlyphPosition]: ...

def shape(font: Font, buffer: Buffer, features: dict[str, bool] | None = None) -> None: ...
