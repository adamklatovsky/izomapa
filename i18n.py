"""Build-time UI translations. City data and protocol identifiers are not translated."""
import json
import re
from functools import lru_cache
from pathlib import Path

LANGUAGES = ('cs', 'sr-Latn', 'en', 'de')


def language(config):
    lang = config.get('jazyk', 'cs')
    if lang not in LANGUAGES:
        supported = ', '.join(f'"{value}"' for value in LANGUAGES)
        raise SystemExit(f'Nepodporovaný jazyk {lang!r}; podporované jazyky: {supported}.')
    return lang


@lru_cache
def dictionary(lang='cs'):
    language({'jazyk': lang})
    return json.loads((Path(__file__).parent / 'i18n' / f'{lang}.json').read_text(encoding='utf-8'))


def script_json(value):
    """JSON safe inside an inline script, including user-supplied text."""
    return json.dumps(value, ensure_ascii=False).replace('<', '\\u003c').replace('\u2028', '\\u2028').replace('\u2029', '\\u2029')


def localize_template(template, lang='cs'):
    data = dictionary(lang)
    # Only explicit source placeholders, before city values are interpolated.
    template = re.sub(r'\{\{i18n:(\w+)\}\}', lambda m: data['html'][m[1]], template)
    client = {section: data[section] for section in ('js', 'building', 'search', 'report')}
    return template.replace('{{I18N}}', script_json(client)).replace('{{JAZYK}}', lang)


def city_texts(name, lang='cs', rod='ý'):
    data = dictionary(lang)['city']
    adj = data['adjective'].format(rod=rod)
    return {'jazyk': lang, 'nazev': name, 'titulek': f'{adj} {name}', 'h1': [adj, name],
            'podtitul': data['subtitle'].format(name=name), 'popis': data['description'].format(name=name)}
