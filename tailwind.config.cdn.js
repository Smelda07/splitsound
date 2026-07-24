tailwind.config = {
    theme: {
        extend: {
            screens: {
                'xxs': "320px",
                '3xl': "1800px",
                '4xl': "2420px",
                'square': {
                    'raw': '(height: 1024px) and (width: 1280px)' 
                },
                '1366x768': {
                    'raw': '(height: 768px) and (width: 1366px)'
                },
                'xs': {
                    'raw': '(min-width: 389px) and (max-width: 639px)'
                },
                'iphone4': {
                    'raw': '(height: 480px) and (width: 320px)'
                },
                'tabletLG': {
                    'raw': '(max-height: 1368px) and (max-width: 1024px) and (min-width: 912px) and (min-height: 1266px)'
                },
                'tabletMD': {
                    'raw': '(max-height: 1280px) and (max-width: 924px) and (min-width: 600px) and (min-height: 1024px)'
                },
                'tabletSM': {
                    'raw': '(max-height: 1023px) and (max-width: 599px) and (min-width: 540px) and (min-height: 720px)'
                },
            },
            gridTemplateColumns: {
                '30': 'repeat(30, minmax(0, 1fr))',
                '15': 'repeat(15, minmax(0, 1fr))',
                '16': 'repeat(16, minmax(0, 1fr))',
              }
        }
    }
}