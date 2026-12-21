import sys,json
from lxml import html
def node(e): return [e.tag,dict(e.attrib),e.text or '',[node(x) for x in e if isinstance(x.tag,str)]]
print(json.dumps(node(html.document_fromstring(open(sys.argv[1],"r").read()))))
